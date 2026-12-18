import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import Razorpay from 'razorpay';
import { authenticateRequest, isSupabaseConfigured, supabaseAdmin } from './supabase.js';

const app = express();
const PORT = Number(process.env.PORT) || 5000;

const allowedOrigins = (process.env.FRONTEND_URL || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' }));

const isRazorpayConfigured = Boolean(
  process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET
);

const razorpay = isRazorpayConfigured
  ? new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET,
    })
  : null;

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'mana-polam-backend',
    supabaseConfigured: isSupabaseConfigured,
    razorpayConfigured: isRazorpayConfigured,
    timestamp: new Date().toISOString(),
  });
});

// Public: list available products
app.get('/api/products', async (req, res) => {
  if (!supabaseAdmin) {
    return res.status(503).json({ error: 'Supabase not configured' });
  }

  const { category, search } = req.query;
  let query = supabaseAdmin
    .from('products')
    .select('*')
    .eq('is_available', true)
    .order('created_at', { ascending: false });

  if (category && category !== 'All') {
    query = query.eq('category', category);
  }
  if (search && typeof search === 'string' && search.trim()) {
    const term = search.trim();
    query = query.or(
      `name.ilike.%${term}%,telugu_name.ilike.%${term}%,village.ilike.%${term}%,category.ilike.%${term}%`
    );
  }

  const { data, error } = await query;
  if (error) {
    return res.status(500).json({ error: error.message });
  }
  res.json({ products: data || [] });
});

// Farmer/Admin: add a new product
app.post('/api/products', authenticateRequest, async (req, res) => {
  if (!['farmer', 'admin'].includes(req.profile?.role)) {
    return res.status(403).json({
      error: 'Only farmer or admin accounts can add products',
    });
  }

  const {
    name,
    telugu_name,
    category,
    description,
    price_inr,
    unit,
    stock_qty,
    village,
    district,
    farmer_name,
    image_url,
  } = req.body;

  if (!name || !category || !price_inr || !village) {
    return res.status(400).json({
      error: 'name, category, price_inr, and village are required',
    });
  }

  const { data, error } = await supabaseAdmin
    .from('products')
    .insert({
      farmer_id: req.user.id,
      name: String(name).trim(),
      telugu_name: telugu_name ? String(telugu_name).trim() : null,
      category,
      description: description ? String(description).trim() : null,
      price_inr: Number(price_inr),
      unit: unit ? String(unit).trim() : 'kg',
      stock_qty: Number(stock_qty ?? 0),
      village: String(village).trim(),
      district: district ? String(district).trim() : null,
      farmer_name: farmer_name ? String(farmer_name).trim() : req.profile.full_name || 'Local Farmer',
      image_url: image_url ? String(image_url).trim() : null,
      is_available: true,
    })
    .select()
    .single();

  if (error) {
    return res.status(400).json({ error: error.message });
  }
  res.status(201).json({ product: data });
});

// Customer: place an order (COD or Razorpay)
app.post('/api/orders', authenticateRequest, async (req, res) => {
  const { customer_name, customer_phone, delivery_address, payment_method, items } = req.body;

  if (!customer_name || !customer_phone || !delivery_address) {
    return res.status(400).json({
      error: 'customer_name, customer_phone, and delivery_address are required',
    });
  }
  if (!['cod', 'razorpay'].includes(payment_method)) {
    return res.status(400).json({ error: 'payment_method must be cod or razorpay' });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Order must contain at least one item' });
  }

  const productIds = items.map((i) => i.product_id);
  const { data: dbProducts, error: prodErr } = await supabaseAdmin
    .from('products')
    .select('id, name, price_inr, stock_qty')
    .in('id', productIds);

  if (prodErr) {
    return res.status(500).json({ error: prodErr.message });
  }

  const productMap = new Map((dbProducts || []).map((p) => [p.id, p]));
  let totalInr = 0;
  const orderItemsPayload = [];

  for (const item of items) {
    const product = productMap.get(item.product_id);
    const qty = Number(item.quantity);
    if (!product) {
      return res.status(400).json({ error: `Product not found: ${item.product_id}` });
    }
    if (!Number.isInteger(qty) || qty <= 0) {
      return res.status(400).json({ error: `Invalid quantity for ${product.name}` });
    }
    if (product.stock_qty < qty) {
      return res.status(400).json({ error: `Insufficient stock for ${product.name}` });
    }
    totalInr += Number(product.price_inr) * qty;
    orderItemsPayload.push({
      product_id: product.id,
      product_name: product.name,
      quantity: qty,
      unit_price_inr: Number(product.price_inr),
    });
  }

  let razorpayOrder = null;
  if (payment_method === 'razorpay') {
    if (!razorpay) {
      return res.status(503).json({
        error: 'Razorpay is not configured on the backend. Use Cash on Delivery or add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.',
      });
    }
    razorpayOrder = await razorpay.orders.create({
      amount: Math.round(totalInr * 100),
      currency: 'INR',
      receipt: `mp_${Date.now()}`,
    });
  }

  const { data: order, error: orderErr } = await supabaseAdmin
    .from('orders')
    .insert({
      customer_id: req.user.id,
      customer_name: String(customer_name).trim(),
      customer_phone: String(customer_phone).trim(),
      delivery_address: String(delivery_address).trim(),
      payment_method,
      payment_status: 'pending',
      order_status: payment_method === 'cod' ? 'confirmed' : 'placed',
      razorpay_order_id: razorpayOrder ? razorpayOrder.id : null,
      total_inr: Number(totalInr.toFixed(2)),
    })
    .select()
    .single();

  if (orderErr) {
    return res.status(500).json({ error: orderErr.message });
  }

  const itemsWithOrderId = orderItemsPayload.map((item) => ({
    ...item,
    order_id: order.id,
  }));

  const { error: itemsErr } = await supabaseAdmin.from('order_items').insert(itemsWithOrderId);
  if (itemsErr) {
    return res.status(500).json({ error: itemsErr.message });
  }

  // Decrement stock for each ordered product
  for (const item of orderItemsPayload) {
    const current = productMap.get(item.product_id);
    await supabaseAdmin
      .from('products')
      .update({ stock_qty: Math.max(0, current.stock_qty - item.quantity) })
      .eq('id', item.product_id);
  }

  res.status(201).json({
    order,
    razorpayOrder,
    razorpayKeyId: isRazorpayConfigured ? process.env.RAZORPAY_KEY_ID : null,
  });
});

// Customer: verify Razorpay payment signature
app.post('/api/payments/verify', authenticateRequest, async (req, res) => {
  if (!isRazorpayConfigured) {
    return res.status(503).json({ error: 'Razorpay is not configured' });
  }

  const { order_id, razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
  if (!order_id || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({ error: 'Missing payment verification fields' });
  }

  const expectedSignature = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest('hex');

  if (expectedSignature !== razorpay_signature) {
    await supabaseAdmin
      .from('orders')
      .update({ payment_status: 'failed' })
      .eq('id', order_id)
      .eq('customer_id', req.user.id);

    return res.status(400).json({ error: 'Invalid payment signature' });
  }

  const { data, error } = await supabaseAdmin
    .from('orders')
    .update({
      payment_status: 'paid',
      order_status: 'confirmed',
      razorpay_payment_id,
    })
    .eq('id', order_id)
    .eq('customer_id', req.user.id)
    .select()
    .single();

  if (error) {
    return res.status(500).json({ error: error.message });
  }
  res.json({ verified: true, order: data });
});

// Customer: list my orders
app.get('/api/orders/mine', authenticateRequest, async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('orders')
    .select('*, order_items(*)')
    .eq('customer_id', req.user.id)
    .order('created_at', { ascending: false });

  if (error) {
    return res.status(500).json({ error: error.message });
  }
  res.json({ orders: data || [] });
});

app.listen(PORT, () => {
  console.log(`Mana Polam backend listening on http://localhost:${PORT}`);
});
