import { useEffect, useMemo, useState } from 'react';
import {
  Leaf,
  LogIn,
  LogOut,
  MapPin,
  Package,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import { apiFetch } from './lib/api';

const CATEGORIES = [
  'All',
  'Vegetables',
  'Fruits',
  'Rice',
  'Grains',
  'Pulses',
  'Dairy',
  'Other agricultural products',
];

export default function App() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);

  const [products, setProducts] = useState([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchTerm, setSearchTerm] = useState('');

  const [cart, setCart] = useState([]);
  const [showCart, setShowCart] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(null); // 'login' | 'register' | null
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [showOrders, setShowOrders] = useState(false);
  const [orders, setOrders] = useState([]);

  const [toast, setToast] = useState(null);

  const notify = (message, type = 'info') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setLoadingProducts(false);
      return;
    }

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session || null);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession || null);
    });

    return () => listener?.subscription?.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session?.user || !supabase) {
      setProfile(null);
      return;
    }
    supabase
      .from('profiles')
      .select('*')
      .eq('id', session.user.id)
      .maybeSingle()
      .then(({ data }) => setProfile(data || null));
  }, [session]);

  const loadProducts = async () => {
    if (!isSupabaseConfigured || !supabase) {
      setLoadingProducts(false);
      return;
    }
    setLoadingProducts(true);
    try {
      const { data, error } = await supabase
        .from('products')
        .select('*')
        .eq('is_available', true)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setProducts(data || []);
    } catch (err) {
      notify(err.message || 'Could not load products', 'error');
    } finally {
      setLoadingProducts(false);
    }
  };

  useEffect(() => {
    loadProducts();
  }, []);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products.filter((p) => {
      const matchesCat = selectedCategory === 'All' || p.category === selectedCategory;
      if (!matchesCat) return false;
      if (!q) return true;
      return (
        p.name?.toLowerCase().includes(q) ||
        p.telugu_name?.toLowerCase().includes(q) ||
        p.village?.toLowerCase().includes(q) ||
        p.category?.toLowerCase().includes(q)
      );
    });
  }, [products, selectedCategory, searchTerm]);

  const addToCart = (product) => {
    setCart((prev) => {
      const existing = prev.find((item) => item.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.id === product.id
            ? { ...item, quantity: Math.min(item.quantity + 1, product.stock_qty || 99) }
            : item
        );
      }
      return [...prev, { ...product, quantity: 1 }];
    });
    notify(`Added ${product.name} to cart`, 'success');
  };

  const updateCartQty = (id, delta) => {
    setCart((prev) =>
      prev
        .map((item) => (item.id === id ? { ...item, quantity: item.quantity + delta } : item))
        .filter((item) => item.quantity > 0)
    );
  };

  const cartTotal = cart.reduce((sum, item) => sum + Number(item.price_inr) * item.quantity, 0);
  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  const loadOrders = async () => {
    if (!session?.access_token) return;
    try {
      const data = await apiFetch('/api/orders/mine', { token: session.access_token });
      setOrders(data.orders || []);
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const handleLogout = async () => {
    if (supabase) await supabase.auth.signOut();
    setProfile(null);
    notify('Logged out');
  };

  const isFarmerOrAdmin = profile?.role === 'farmer' || profile?.role === 'admin';

  return (
    <div className="app-shell">
      {!isSupabaseConfigured && (
        <div className="config-banner">
          Supabase is not configured yet. Copy <code>.env.example</code> to <code>.env</code> and
          add your Supabase URL &amp; Anon Key.
        </div>
      )}

      {toast && <div className={`toast toast-${toast.type}`}>{toast.message}</div>}

      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <Leaf size={20} />
          </div>
          <div>
            <div className="brand-title">Mana Polam</div>
            <div className="brand-sub">మన పొలం</div>
          </div>
        </div>

        <div className="topbar-actions">
          {session ? (
            <>
              {isFarmerOrAdmin && (
                <button className="btn btn-primary" onClick={() => setShowAddProduct(true)}>
                  <Plus size={16} /> Add Product
                </button>
              )}
              <button
                className="btn btn-outline"
                onClick={() => {
                  setShowOrders(true);
                  loadOrders();
                }}
              >
                <Package size={16} /> My Orders
              </button>
              <button className="btn btn-outline" onClick={() => setShowCart(true)}>
                <ShoppingCart size={16} /> Cart ({cartCount})
              </button>
              <button className="btn btn-ghost" onClick={handleLogout} title="Logout">
                <LogOut size={16} /> {profile?.full_name || 'Account'}
              </button>
            </>
          ) : (
            <>
              <button className="btn btn-outline" onClick={() => setShowCart(true)}>
                <ShoppingCart size={16} /> Cart ({cartCount})
              </button>
              <button className="btn btn-outline" onClick={() => setShowAuthModal('login')}>
                <LogIn size={16} /> Login
              </button>
              <button className="btn btn-primary" onClick={() => setShowAuthModal('register')}>
                <UserPlus size={16} /> Register
              </button>
            </>
          )}
        </div>
      </header>

      <section className="hero">
        <span className="hero-badge">Andhra Pradesh &amp; Telangana</span>
        <h1>Mana Polam - రైతు నుండి నేరుగా మీ ఇంటికి</h1>
        <p>Raitu Nunchi Neeruga Mee Intiki</p>
        <div className="search-wrap">
          <Search size={18} className="search-icon" />
          <input
            type="text"
            placeholder="Search vegetables, fruits, rice, or village..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      </section>

      <main className="container">
        <div className="categories">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              className={`cat-pill ${selectedCategory === cat ? 'active' : ''}`}
              onClick={() => setSelectedCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>

        <h2 className="section-title">తాజా పంట ఉత్పత్తులు (Latest Products)</h2>

        {loadingProducts ? (
          <div className="empty-card">Loading fresh farm products...</div>
        ) : filteredProducts.length === 0 ? (
          <div className="empty-card">No products available yet</div>
        ) : (
          <div className="product-grid">
            {filteredProducts.map((product) => (
              <article key={product.id} className="product-card">
                <div className="product-img-wrap">
                  <img
                    src={
                      product.image_url ||
                      'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=800&q=80'
                    }
                    alt={product.name}
                  />
                  <span className="cat-tag">{product.category}</span>
                </div>
                <div className="product-body">
                  <h3>{product.name}</h3>
                  {product.telugu_name && <div className="telugu-name">{product.telugu_name}</div>}
                  <div className="village-row">
                    <MapPin size={14} />
                    <span>
                      {product.village}
                      {product.district ? `, ${product.district}` : ''} • {product.farmer_name}
                    </span>
                  </div>
                  {product.description && <p className="product-desc">{product.description}</p>}
                  <div className="product-footer">
                    <div>
                      <span className="price">₹{Number(product.price_inr).toFixed(0)}</span>
                      <span className="unit"> / {product.unit}</span>
                      <div className="stock">Stock: {product.stock_qty}</div>
                    </div>
                    <button
                      className="btn btn-primary"
                      disabled={product.stock_qty <= 0}
                      onClick={() => addToCart(product)}
                    >
                      {product.stock_qty > 0 ? 'Add' : 'Sold Out'}
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>

      {showAuthModal && (
        <AuthModal
          mode={showAuthModal}
          onClose={() => setShowAuthModal(null)}
          onSuccess={(msg) => {
            setShowAuthModal(null);
            notify(msg, 'success');
          }}
          onError={(msg) => notify(msg, 'error')}
        />
      )}

      {showAddProduct && (
        <AddProductModal
          session={session}
          profile={profile}
          onClose={() => setShowAddProduct(false)}
          onCreated={() => {
            setShowAddProduct(false);
            loadProducts();
            notify('Product added!', 'success');
          }}
          onError={(msg) => notify(msg, 'error')}
        />
      )}

      {showCart && (
        <CartDrawer
          cart={cart}
          total={cartTotal}
          session={session}
          profile={profile}
          onClose={() => setShowCart(false)}
          onUpdateQty={updateCartQty}
          onRequireLogin={() => {
            setShowCart(false);
            setShowAuthModal('login');
          }}
          onOrderSuccess={(msg) => {
            setCart([]);
            setShowCart(false);
            loadProducts();
            notify(msg, 'success');
          }}
          onError={(msg) => notify(msg, 'error')}
        />
      )}

      {showOrders && (
        <OrdersModal orders={orders} onClose={() => setShowOrders(false)} />
      )}
    </div>
  );
}

function AuthModal({ mode, onClose, onSuccess, onError }) {
  const [isRegister, setIsRegister] = useState(mode === 'register');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState('customer');
  const [village, setVillage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isSupabaseConfigured || !supabase) {
      return onError('Configure Supabase in .env before logging in.');
    }
    setSubmitting(true);
    try {
      if (isRegister) {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { full_name: fullName, role, village },
          },
        });
        if (error) throw error;
        onSuccess('Account created! Check your email if confirmation is enabled.');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        onSuccess('Logged in successfully!');
      }
    } catch (err) {
      onError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="modal-header">
          <h3>{isRegister ? 'Register on Mana Polam' : 'Login to Mana Polam'}</h3>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="form-stack">
          {isRegister && (
            <>
              <label>
                Full Name
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Rama Rao"
                />
              </label>
              <label>
                Account Type
                <select value={role} onChange={(e) => setRole(e.target.value)}>
                  <option value="customer">Customer (Buy Farm Products)</option>
                  <option value="farmer">Farmer / Seller (Sell Products)</option>
                </select>
              </label>
              <label>
                Village / Town
                <input
                  value={village}
                  onChange={(e) => setVillage(e.target.value)}
                  placeholder="e.g. Guntur"
                />
              </label>
            </>
          )}
          <label>
            Email
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </label>
          <label>
            Password
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
            />
          </label>
          <button className="btn btn-primary full-width" disabled={submitting}>
            {submitting ? 'Please wait...' : isRegister ? 'Create Account' : 'Login'}
          </button>
        </form>
        <button
          className="link-btn"
          onClick={() => setIsRegister((prev) => !prev)}
        >
          {isRegister ? 'Already have an account? Login' : 'New here? Register'}
        </button>
      </div>
    </div>
  );
}

function AddProductModal({ session, profile, onClose, onCreated, onError }) {
  const [form, setForm] = useState({
    name: '',
    telugu_name: '',
    category: 'Vegetables',
    price_inr: '',
    unit: 'kg',
    stock_qty: '50',
    village: profile?.village || '',
    district: profile?.district || '',
    description: '',
    image_url: '',
  });
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/products', {
        method: 'POST',
        token: session.access_token,
        body: {
          ...form,
          price_inr: Number(form.price_inr),
          stock_qty: Number(form.stock_qty),
          farmer_name: profile?.full_name || 'Local Farmer',
        },
      });
      onCreated();
    } catch (err) {
      onError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="modal-header">
          <h3>Add Farm Product</h3>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="form-stack">
          <label>
            Product Name *
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Country Tomatoes"
            />
          </label>
          <label>
            Telugu Name (optional)
            <input
              value={form.telugu_name}
              onChange={(e) => setForm({ ...form, telugu_name: e.target.value })}
              placeholder="e.g. నాటు టమోటా"
            />
          </label>
          <div className="form-row">
            <label>
              Category *
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              >
                {CATEGORIES.filter((c) => c !== 'All').map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Unit *
              <input
                required
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                placeholder="kg / bunch / litre"
              />
            </label>
          </div>
          <div className="form-row">
            <label>
              Price (₹) *
              <input
                type="number"
                required
                min="1"
                value={form.price_inr}
                onChange={(e) => setForm({ ...form, price_inr: e.target.value })}
              />
            </label>
            <label>
              Stock Qty *
              <input
                type="number"
                required
                min="1"
                value={form.stock_qty}
                onChange={(e) => setForm({ ...form, stock_qty: e.target.value })}
              />
            </label>
          </div>
          <div className="form-row">
            <label>
              Village *
              <input
                required
                value={form.village}
                onChange={(e) => setForm({ ...form, village: e.target.value })}
              />
            </label>
            <label>
              District
              <input
                value={form.district}
                onChange={(e) => setForm({ ...form, district: e.target.value })}
              />
            </label>
          </div>
          <label>
            Image URL (optional)
            <input
              value={form.image_url}
              onChange={(e) => setForm({ ...form, image_url: e.target.value })}
              placeholder="https://..."
            />
          </label>
          <label>
            Description
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </label>
          <button className="btn btn-primary full-width" disabled={submitting}>
            {submitting ? 'Publishing...' : 'Publish Product'}
          </button>
        </form>
      </div>
    </div>
  );
}

function CartDrawer({
  cart,
  total,
  session,
  profile,
  onClose,
  onUpdateQty,
  onRequireLogin,
  onOrderSuccess,
  onError,
}) {
  const [customerName, setCustomerName] = useState(profile?.full_name || '');
  const [customerPhone, setCustomerPhone] = useState(profile?.phone || '');
  const [address, setAddress] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cod');
  const [placing, setPlacing] = useState(false);

  const handlePlaceOrder = async (e) => {
    e.preventDefault();
    if (!session) {
      return onRequireLogin();
    }
    if (cart.length === 0) return;

    setPlacing(true);
    try {
      const payload = {
        customer_name: customerName,
        customer_phone: customerPhone,
        delivery_address: address,
        payment_method: paymentMethod,
        items: cart.map((item) => ({ product_id: item.id, quantity: item.quantity })),
      };

      const res = await apiFetch('/api/orders', {
        method: 'POST',
        token: session.access_token,
        body: payload,
      });

      if (paymentMethod === 'cod') {
        onOrderSuccess(`Order #${res.order.id.slice(0, 8)} placed (Cash on Delivery)!`);
        return;
      }

      if (!window.Razorpay || !res.razorpayOrder || !res.razorpayKeyId) {
        onError('Razorpay checkout unavailable. Try Cash on Delivery.');
        return;
      }

      const rzp = new window.Razorpay({
        key: res.razorpayKeyId,
        amount: res.razorpayOrder.amount,
        currency: 'INR',
        name: 'Mana Polam',
        description: 'Fresh Farm Produce Order',
        order_id: res.razorpayOrder.id,
        handler: async (response) => {
          try {
            await apiFetch('/api/payments/verify', {
              method: 'POST',
              token: session.access_token,
              body: {
                order_id: res.order.id,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              },
            });
            onOrderSuccess('Payment verified & order confirmed!');
          } catch (verifyErr) {
            onError(verifyErr.message);
          }
        },
        prefill: { name: customerName, contact: customerPhone },
        theme: { color: '#15803d' },
      });
      rzp.open();
    } catch (err) {
      onError(err.message);
    } finally {
      setPlacing(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="drawer">
        <div className="modal-header">
          <h3>Your Cart ({cart.length})</h3>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {cart.length === 0 ? (
          <div className="empty-card">Your cart is empty.</div>
        ) : (
          <>
            <div className="cart-items">
              {cart.map((item) => (
                <div key={item.id} className="cart-item">
                  <div>
                    <strong>{item.name}</strong>
                    <div className="muted">
                      ₹{item.price_inr} / {item.unit}
                    </div>
                  </div>
                  <div className="qty-controls">
                    <button onClick={() => onUpdateQty(item.id, -1)}>-</button>
                    <span>{item.quantity}</span>
                    <button onClick={() => onUpdateQty(item.id, 1)}>+</button>
                    <button
                      className="icon-btn"
                      onClick={() => onUpdateQty(item.id, -item.quantity)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="cart-total">
              <span>Total</span>
              <strong>₹{total.toFixed(2)}</strong>
            </div>

            <form onSubmit={handlePlaceOrder} className="form-stack">
              <label>
                Full Name *
                <input
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                />
              </label>
              <label>
                Phone Number *
                <input
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                />
              </label>
              <label>
                Delivery Address *
                <textarea
                  required
                  rows={2}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
              </label>
              <label>
                Payment Method
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                >
                  <option value="cod">Cash on Delivery (COD)</option>
                  <option value="razorpay">Online Payment (UPI / Card via Razorpay)</option>
                </select>
              </label>
              <button className="btn btn-primary full-width" disabled={placing}>
                {placing
                  ? 'Processing...'
                  : session
                  ? `Place Order (₹${total.toFixed(0)})`
                  : 'Login to Place Order'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

function OrdersModal({ orders, onClose }) {
  return (
    <div className="modal-backdrop">
      <div className="modal modal-wide">
        <div className="modal-header">
          <h3>My Orders</h3>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        {orders.length === 0 ? (
          <div className="empty-card">You haven&apos;t placed any orders yet.</div>
        ) : (
          <div className="orders-list">
            {orders.map((order) => (
              <div key={order.id} className="order-card">
                <div className="order-top">
                  <strong>Order #{order.id.slice(0, 8)}</strong>
                  <span className="status-pill">
                    {order.order_status} • {order.payment_method.toUpperCase()} ({order.payment_status})
                  </span>
                </div>
                <div className="muted">
                  Total: ₹{Number(order.total_inr).toFixed(2)} • {order.delivery_address}
                </div>
                <ul className="order-items-list">
                  {(order.order_items || []).map((item) => (
                    <li key={item.id}>
                      {item.product_name} × {item.quantity} (₹{item.unit_price_inr})
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
