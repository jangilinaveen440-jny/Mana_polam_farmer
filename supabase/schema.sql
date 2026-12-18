-- Mana Polam: Supabase Schema & Seed Data
-- Run this in Supabase SQL Editor (https://supabase.com/dashboard/project/_/sql)

create extension if not exists "pgcrypto";

grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

-- 1. User profiles (extends auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text,
  role text not null default 'customer' check (role in ('customer', 'farmer', 'admin')),
  village text,
  district text,
  state text default 'Andhra Pradesh',
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "Public profiles are viewable by everyone" on public.profiles;
create policy "Public profiles are viewable by everyone"
  on public.profiles for select
  using (true);

drop policy if exists "Users can insert their own profile" on public.profiles;
create policy "Users can insert their own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update
  using (auth.uid() = id);

-- Automatically create a profile row when a new user signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, role, village)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'role', 'customer'),
    new.raw_user_meta_data ->> 'village'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 2. Products table
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  farmer_id uuid references public.profiles(id) on delete set null,
  name text not null,
  telugu_name text,
  category text not null check (
    category in (
      'Vegetables',
      'Fruits',
      'Rice',
      'Grains',
      'Pulses',
      'Dairy',
      'Other agricultural products'
    )
  ),
  description text,
  price_inr numeric(10, 2) not null check (price_inr > 0),
  unit text not null default 'kg',
  stock_qty integer not null default 0 check (stock_qty >= 0),
  village text not null,
  district text,
  farmer_name text not null default 'Local Farmer',
  image_url text,
  is_available boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.products enable row level security;

drop policy if exists "Products are viewable by everyone" on public.products;
create policy "Products are viewable by everyone"
  on public.products for select
  using (true);

drop policy if exists "Farmers and admins can insert products" on public.products;
create policy "Farmers and admins can insert products"
  on public.products for insert
  with check (
    auth.uid() is not null
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('farmer', 'admin')
    )
  );

drop policy if exists "Farmers can update own products" on public.products;
create policy "Farmers can update own products"
  on public.products for update
  using (
    auth.uid() = farmer_id
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  );

drop policy if exists "Farmers can delete own products" on public.products;
create policy "Farmers can delete own products"
  on public.products for delete
  using (
    auth.uid() = farmer_id
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'admin'
    )
  );

-- 3. Orders & Order Items
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.profiles(id) on delete set null,
  customer_name text not null,
  customer_phone text not null,
  delivery_address text not null,
  payment_method text not null check (payment_method in ('cod', 'razorpay')),
  payment_status text not null default 'pending' check (payment_status in ('pending', 'paid', 'failed')),
  order_status text not null default 'placed' check (order_status in ('placed', 'confirmed', 'shipped', 'delivered', 'cancelled')),
  razorpay_order_id text,
  razorpay_payment_id text,
  total_inr numeric(10, 2) not null check (total_inr >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  quantity integer not null check (quantity > 0),
  unit_price_inr numeric(10, 2) not null check (unit_price_inr >= 0)
);

alter table public.orders enable row level security;
alter table public.order_items enable row level security;

drop policy if exists "Users can view their own orders" on public.orders;
create policy "Users can view their own orders"
  on public.orders for select
  using (auth.uid() = customer_id);

drop policy if exists "Authenticated users can create orders" on public.orders;
create policy "Authenticated users can create orders"
  on public.orders for insert
  with check (auth.uid() = customer_id);

drop policy if exists "Users can view their own order items" on public.order_items;
create policy "Users can view their own order items"
  on public.order_items for select
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_items.order_id and o.customer_id = auth.uid()
    )
  );

drop policy if exists "Users can insert items for their own orders" on public.order_items;
create policy "Users can insert items for their own orders"
  on public.order_items for insert
  with check (
    exists (
      select 1 from public.orders o
      where o.id = order_items.order_id and o.customer_id = auth.uid()
    )
  );

-- 4. Seed real initial farm products (idempotent: only inserts if table is empty)
insert into public.products (name, telugu_name, category, description, price_inr, unit, stock_qty, village, district, farmer_name, image_url)
select * from (
  values
    ('Country Tomatoes', 'నాటు టమోటా', 'Vegetables', 'Sun-ripened chemical-free country tomatoes harvested fresh every morning.', 40.00, 'kg', 120, 'Madanapalle', 'Annamayya', 'Rama Rao', 'https://images.unsplash.com/photo-1592924357228-91a4daadcfea?auto=format&fit=crop&w=800&q=80'),
    ('Guntur Red Chillies', 'గుంటూరు మిర్చి', 'Other agricultural products', 'Aromatic Teja & Sannam red chillies sun-dried on farm.', 260.00, 'kg', 60, 'Prathipadu', 'Guntur', 'Srinivasulu', 'https://images.unsplash.com/photo-1588252303782-cb80119abd6d?auto=format&fit=crop&w=800&q=80'),
    ('Banganapalle Mangoes', 'బంగినపల్లి మామిడి', 'Fruits', 'Naturally ripened sweet Banganapalle mangoes without carbide.', 110.00, 'kg', 90, 'Nuzvid', 'Eluru', 'Venkateswara Rao', 'https://images.unsplash.com/photo-1553279768-865429fa0078?auto=format&fit=crop&w=800&q=80'),
    ('Sona Masoori Rice (Aged)', 'సోనా మసూరి బియ్యం', 'Rice', '12-month aged, lightweight aromatic Sona Masoori rice.', 62.00, 'kg', 500, 'Miryalaguda', 'Nalgonda', 'Mallaiah', 'https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=800&q=80'),
    ('Finger Millet (Ragi)', 'రాగులు', 'Grains', 'Stone-cleaned rainfed organic Ragi rich in calcium and iron.', 55.00, 'kg', 200, 'Araku Valley', 'ASR', 'Lakshmi Devi', 'https://images.unsplash.com/photo-1607672632458-9eb5699634ab?auto=format&fit=crop&w=800&q=80'),
    ('Red Gram (Toor Dal)', 'కందిపప్పు', 'Pulses', 'Unpolished farm-milled red gram dal with natural aroma.', 145.00, 'kg', 150, 'Tandur', 'Vikarabad', 'Narsimha Reddy', 'https://images.unsplash.com/photo-1585996746431-3b7f9a0a642e?auto=format&fit=crop&w=800&q=80'),
    ('A2 Buffalo Ghee', 'దేశీ నెయ్యి', 'Dairy', 'Bilona-churned pure A2 buffalo ghee made in small batches.', 720.00, '500ml', 35, 'Ongole', 'Prakasam', 'Padmavathi', 'https://images.unsplash.com/photo-1631452180519-c014fe946bc7?auto=format&fit=crop&w=800&q=80'),
    ('Fresh Gongura Leaves', 'గోంగూర', 'Vegetables', 'Tender red-stemmed Andhra gongura bunches picked daily.', 25.00, 'bunch', 80, 'Tenali', 'Guntur', 'Subba Rao', 'https://images.unsplash.com/photo-1576045057995-568f588f82fb?auto=format&fit=crop&w=800&q=80')
) as seed(name, telugu_name, category, description, price_inr, unit, stock_qty, village, district, farmer_name, image_url)
where not exists (select 1 from public.products limit 1);
