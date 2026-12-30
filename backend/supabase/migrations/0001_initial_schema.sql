-- Bismilah Mobiles — Initial Postgres Schema
-- Run in Supabase Dashboard SQL Editor or via `supabase db push`

create extension if not exists "pgcrypto";

-- ============================================================================
-- 1. Role & Status Enums
-- ============================================================================
do $$ begin
  create type public.user_role as enum ('OWNER', 'MANAGER', 'TECHNICIAN', 'CASHIER', 'CUSTOMER');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.inventory_status as enum ('in_stock', 'reserved', 'sold', 'returned');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.payment_method as enum ('pay_in_store', 'upi', 'cash', 'razorpay', 'cashfree');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.payment_status as enum ('pending', 'paid', 'failed', 'refunded');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.order_status as enum ('placed', 'confirmed', 'ready_for_pickup', 'completed', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.repair_status as enum ('received', 'diagnosing', 'waiting_parts', 'in_repair', 'ready', 'delivered', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.ledger_entry_type as enum ('sale', 'repair', 'expense', 'credit_udhaar', 'settlement');
exception when duplicate_object then null; end $$;

-- ============================================================================
-- 2. Updated-At Trigger Helper
-- ============================================================================
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ============================================================================
-- 3. Profiles (linked to auth.users)
-- ============================================================================
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role public.user_role not null default 'CUSTOMER',
  full_name text not null,
  phone text,
  mfa_enforced boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 4. Products Catalog
-- ============================================================================
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  sku text unique not null,
  name text not null,
  category text not null,
  brand text not null default 'Generic',
  specs jsonb not null default '{}'::jsonb,
  price numeric(12, 2) not null check (price >= 0),
  stock_qty integer not null default 0 check (stock_qty >= 0),
  is_serialized boolean not null default false,
  image_url text,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_products_category on public.products(category);
create index if not exists idx_products_active on public.products(is_active);

drop trigger if exists trg_products_updated_at on public.products;
create trigger trg_products_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 5. Serialized Inventory Items (IMEI Tracking)
-- ============================================================================
create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  imei_1 text unique,
  imei_2 text unique,
  serial_number text unique,
  status public.inventory_status not null default 'in_stock',
  cost_price numeric(12, 2) check (cost_price >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_imei_or_serial check (imei_1 is not null or serial_number is not null)
);

create index if not exists idx_inventory_product_status on public.inventory_items(product_id, status);

drop trigger if exists trg_inventory_items_updated_at on public.inventory_items;
create trigger trg_inventory_items_updated_at
  before update on public.inventory_items
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 6. Orders & Order Items (Strict quantity >= 1 and <= 5)
-- ============================================================================
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text unique not null,
  customer_id uuid references public.profiles(id) on delete set null,
  customer_name text not null,
  customer_phone text not null,
  status public.order_status not null default 'placed',
  payment_method public.payment_method not null default 'pay_in_store',
  payment_status public.payment_status not null default 'pending',
  payment_ref text,
  subtotal numeric(12, 2) not null check (subtotal >= 0),
  tax_rate numeric(5, 2) not null default 0.00 check (tax_rate >= 0 and tax_rate <= 28.00),
  cgst numeric(12, 2) not null default 0.00 check (cgst >= 0),
  sgst numeric(12, 2) not null default 0.00 check (sgst >= 0),
  gstin text,
  total_amount numeric(12, 2) not null check (total_amount >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_orders_customer on public.orders(customer_id);
create index if not exists idx_orders_number on public.orders(order_number);

drop trigger if exists trg_orders_updated_at on public.orders;
create trigger trg_orders_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  product_name text not null,
  unit_price numeric(12, 2) not null check (unit_price >= 0),
  quantity integer not null check (quantity >= 1 and quantity <= 5),
  line_total numeric(12, 2) generated always as (unit_price * quantity) stored
);

create index if not exists idx_order_items_order on public.order_items(order_id);

-- ============================================================================
-- 7. Repair Tickets (Mobile Service Centre)
-- ============================================================================
create table if not exists public.repair_tickets (
  id uuid primary key default gen_random_uuid(),
  ticket_code text unique not null,
  customer_id uuid references public.profiles(id) on delete set null,
  customer_name text not null,
  customer_phone text not null,
  device_brand text not null,
  device_model text not null,
  imei text,
  issue_summary text not null,
  status public.repair_status not null default 'received',
  estimated_cost numeric(12, 2) check (estimated_cost >= 0),
  final_cost numeric(12, 2) check (final_cost >= 0),
  assigned_to uuid references public.profiles(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_repair_tickets_code on public.repair_tickets(ticket_code);
create index if not exists idx_repair_tickets_customer on public.repair_tickets(customer_id);

drop trigger if exists trg_repair_tickets_updated_at on public.repair_tickets;
create trigger trg_repair_tickets_updated_at
  before update on public.repair_tickets
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 8. Accounting Ledger Entries (Non-GST default + optional GST breakdown)
-- ============================================================================
create table if not exists public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  entry_date date not null default current_date,
  entry_type public.ledger_entry_type not null,
  reference_id uuid,
  customer_id uuid references public.profiles(id) on delete set null,
  invoice_number text unique,
  subtotal numeric(12, 2) not null check (subtotal >= 0),
  tax_rate numeric(5, 2) not null default 0.00 check (tax_rate >= 0 and tax_rate <= 28.00),
  cgst numeric(12, 2) not null default 0.00 check (cgst >= 0),
  sgst numeric(12, 2) not null default 0.00 check (sgst >= 0),
  gstin text,
  total_amount numeric(12, 2) not null check (total_amount >= 0),
  payment_mode public.payment_method not null default 'cash',
  udhaar_balance numeric(12, 2) not null default 0.00 check (udhaar_balance >= 0),
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_ledger_date on public.ledger_entries(entry_date desc);
create index if not exists idx_ledger_customer on public.ledger_entries(customer_id);

-- ============================================================================
-- 9. Audit Logs & Webhook Idempotency
-- ============================================================================
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  actor_role public.user_role,
  action text not null,
  table_name text not null,
  record_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_logs_created on public.audit_logs(created_at desc);

create table if not exists public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text not null unique,
  payload_hash text not null,
  status text not null default 'processed',
  processed_at timestamptz not null default now()
);
