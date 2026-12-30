-- Bismilah Mobiles — Row-Level Security (RLS) & Storage Hardening
-- Run after 0001_initial_schema.sql

-- ============================================================================
-- 1. RBAC Helper Functions
-- ============================================================================
create or replace function public.current_user_role()
returns public.user_role
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select role from public.profiles where id = auth.uid()),
    'CUSTOMER'::public.user_role
  );
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_user_role() in ('OWNER', 'MANAGER', 'TECHNICIAN', 'CASHIER');
$$;

create or replace function public.is_owner_or_manager()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_user_role() in ('OWNER', 'MANAGER');
$$;

-- ============================================================================
-- 2. Enable RLS on All Tables
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.inventory_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.repair_tickets enable row level security;
alter table public.ledger_entries enable row level security;
alter table public.audit_logs enable row level security;
alter table public.webhook_events enable row level security;

-- ============================================================================
-- 3. Policies: profiles
-- ============================================================================
drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles for select
  using (id = auth.uid() or public.is_staff());

drop policy if exists "Users can update own non-role fields" on public.profiles;
create policy "Users can update own non-role fields"
  on public.profiles for update
  using (id = auth.uid())
  with check (id = auth.uid() and role = (select role from public.profiles where id = auth.uid()));

drop policy if exists "Owners manage all profiles" on public.profiles;
create policy "Owners manage all profiles"
  on public.profiles for all
  using (public.current_user_role() = 'OWNER')
  with check (public.current_user_role() = 'OWNER');

-- ============================================================================
-- 4. Policies: products
-- ============================================================================
drop policy if exists "Public can read active products" on public.products;
create policy "Public can read active products"
  on public.products for select
  using (is_active = true or public.is_staff());

drop policy if exists "Owner or Manager manages products" on public.products;
create policy "Owner or Manager manages products"
  on public.products for all
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

-- ============================================================================
-- 5. Policies: inventory_items (IMEI)
-- ============================================================================
drop policy if exists "Staff can read inventory items" on public.inventory_items;
create policy "Staff can read inventory items"
  on public.inventory_items for select
  using (public.is_staff());

drop policy if exists "Owner or Manager manages inventory items" on public.inventory_items;
create policy "Owner or Manager manages inventory items"
  on public.inventory_items for all
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

-- ============================================================================
-- 6. Policies: orders & order_items
-- ============================================================================
drop policy if exists "Customers read own orders; staff read all" on public.orders;
create policy "Customers read own orders; staff read all"
  on public.orders for select
  using (customer_id = auth.uid() or public.is_staff());

drop policy if exists "Authenticated customers or cashiers create orders" on public.orders;
create policy "Authenticated customers or cashiers create orders"
  on public.orders for insert
  with check (
    (auth.uid() is not null and customer_id = auth.uid())
    or public.current_user_role() in ('OWNER', 'MANAGER', 'CASHIER')
  );

drop policy if exists "Staff update orders" on public.orders;
create policy "Staff update orders"
  on public.orders for update
  using (public.current_user_role() in ('OWNER', 'MANAGER', 'CASHIER'))
  with check (public.current_user_role() in ('OWNER', 'MANAGER', 'CASHIER'));

drop policy if exists "Customers read own order items; staff read all" on public.order_items;
create policy "Customers read own order items; staff read all"
  on public.order_items for select
  using (
    exists (
      select 1 from public.orders o
      where o.id = order_id and (o.customer_id = auth.uid() or public.is_staff())
    )
  );

drop policy if exists "Customers or staff insert bounded order items" on public.order_items;
create policy "Customers or staff insert bounded order items"
  on public.order_items for insert
  with check (
    quantity >= 1 and quantity <= 5 and
    exists (
      select 1 from public.orders o
      where o.id = order_id and (o.customer_id = auth.uid() or public.current_user_role() in ('OWNER', 'MANAGER', 'CASHIER'))
    )
  );

-- ============================================================================
-- 7. Policies: repair_tickets
-- ============================================================================
drop policy if exists "Customers read own repair tickets; staff read all" on public.repair_tickets;
create policy "Customers read own repair tickets; staff read all"
  on public.repair_tickets for select
  using (customer_id = auth.uid() or public.is_staff());

drop policy if exists "Staff manage repair tickets" on public.repair_tickets;
create policy "Staff manage repair tickets"
  on public.repair_tickets for all
  using (public.current_user_role() in ('OWNER', 'MANAGER', 'TECHNICIAN', 'CASHIER'))
  with check (public.current_user_role() in ('OWNER', 'MANAGER', 'TECHNICIAN', 'CASHIER'));

-- ============================================================================
-- 8. Policies: ledger_entries, audit_logs, webhook_events
-- ============================================================================
drop policy if exists "Owner or Manager reads and writes ledger" on public.ledger_entries;
create policy "Owner or Manager reads and writes ledger"
  on public.ledger_entries for all
  using (public.is_owner_or_manager())
  with check (public.is_owner_or_manager());

drop policy if exists "Owner or Manager reads audit logs" on public.audit_logs;
create policy "Owner or Manager reads audit logs"
  on public.audit_logs for select
  using (public.is_owner_or_manager());

-- webhook_events has no public/client policies (service_role / Edge Function only)

-- ============================================================================
-- 9. Scoped Storage Bucket: product-images (5MB max, JPEG/PNG/WebP only)
-- ============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images',
  'product-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public read product images" on storage.objects;
create policy "Public read product images"
  on storage.objects for select
  using (bucket_id = 'product-images');

drop policy if exists "Owner or Manager uploads product images" on storage.objects;
create policy "Owner or Manager uploads product images"
  on storage.objects for insert
  with check (bucket_id = 'product-images' and public.is_owner_or_manager());

drop policy if exists "Owner or Manager deletes product images" on storage.objects;
create policy "Owner or Manager deletes product images"
  on storage.objects for delete
  using (bucket_id = 'product-images' and public.is_owner_or_manager());
