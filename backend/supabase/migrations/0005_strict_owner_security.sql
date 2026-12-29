-- Bismilah Mobiles — Strict Database Security & Owner Product RPCs
-- Run after 0004_customer_delivery_fields.sql

-- ============================================================================
-- 1. Add sub_category to products for strict row grouping (UV glass, earbuds, neckbands, etc.)
-- ============================================================================
alter table public.products
  add column if not exists sub_category text not null default 'general';

create index if not exists idx_products_cat_subcat
  on public.products(category, sub_category);

-- ============================================================================
-- 2. Lock Down Direct Client Writes on products, inventory_items & repair_tickets
--    (All mutations must go through Edge Functions / SECURITY DEFINER RPCs)
-- ============================================================================
drop policy if exists "Owner or Manager manages products" on public.products;
drop policy if exists "Owner or Manager manages inventory items" on public.inventory_items;
drop policy if exists "Staff manage repair tickets" on public.repair_tickets;

-- Read-only RLS policies remain; direct INSERT/UPDATE/DELETE from browser REST is blocked.

-- ============================================================================
-- 3. Transactional Owner Product Upsert RPC (with RBAC, Rate Limit & Audit Log)
-- ============================================================================
create or replace function public.upsert_owner_product(
  p_sku text,
  p_name text,
  p_category text,
  p_sub_category text default 'general',
  p_brand text default 'Generic',
  p_price numeric default 0,
  p_stock_qty integer default 0,
  p_specs jsonb default '{}'::jsonb,
  p_image_url text default null,
  p_is_serialized boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_role public.user_role := public.current_user_role();
  v_product public.products%rowtype;
begin
  if v_actor is null or v_role not in ('OWNER', 'MANAGER') then
    raise exception 'Unauthorized: OWNER or MANAGER role required';
  end if;

  if not public.check_rate_limit(v_actor::text, 'upsert_owner_product', 40, 60) then
    raise exception 'Too many product updates. Please wait a minute.';
  end if;

  if p_name is null or length(trim(p_name)) < 2 then
    raise exception 'Product name is required';
  end if;

  if p_category is null or length(trim(p_category)) < 2 then
    raise exception 'Category is required';
  end if;

  if p_price < 0 or p_stock_qty < 0 then
    raise exception 'Price and stock quantity cannot be negative';
  end if;

  insert into public.products (
    sku, name, category, sub_category, brand, specs, price, stock_qty,
    is_serialized, image_url, is_active, created_by
  )
  values (
    upper(trim(coalesce(nullif(p_sku, ''), 'BM-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)))),
    trim(p_name),
    trim(p_category),
    lower(trim(coalesce(nullif(p_sub_category, ''), 'general'))),
    trim(coalesce(nullif(p_brand, ''), 'Generic')),
    coalesce(p_specs, '{}'::jsonb),
    round(p_price, 2),
    p_stock_qty,
    coalesce(p_is_serialized, false),
    p_image_url,
    true,
    v_actor
  )
  on conflict (sku) do update
  set name = excluded.name,
      category = excluded.category,
      sub_category = excluded.sub_category,
      brand = excluded.brand,
      specs = excluded.specs,
      price = excluded.price,
      stock_qty = excluded.stock_qty,
      is_serialized = excluded.is_serialized,
      image_url = coalesce(excluded.image_url, public.products.image_url),
      is_active = true
  returning * into v_product;

  insert into public.audit_logs (actor_id, actor_role, action, table_name, record_id, metadata)
  values (
    v_actor,
    v_role,
    'upsert_owner_product',
    'products',
    v_product.id,
    jsonb_build_object('sku', v_product.sku, 'category', v_product.category, 'sub_category', v_product.sub_category, 'price', v_product.price)
  );

  return to_jsonb(v_product);
end;
$$;

-- ============================================================================
-- 4. Aggregated Owner Dashboard Metrics RPC (No raw PII leakage)
-- ============================================================================
create or replace function public.get_owner_dashboard_metrics()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_role public.user_role := public.current_user_role();
  v_total_sales numeric(12, 2);
  v_orders_count integer;
  v_active_products integer;
  v_low_stock integer;
  v_open_repairs integer;
begin
  if v_actor is null or v_role not in ('OWNER', 'MANAGER', 'TECHNICIAN', 'CASHIER') then
    raise exception 'Unauthorized: staff role required';
  end if;

  select coalesce(sum(total_amount), 0), count(*)
  into v_total_sales, v_orders_count
  from public.orders
  where status <> 'cancelled';

  select count(*), count(*) filter (where stock_qty <= 3)
  into v_active_products, v_low_stock
  from public.products
  where is_active = true;

  select count(*)
  into v_open_repairs
  from public.repair_tickets
  where status in ('received', 'diagnosing', 'waiting_parts', 'in_repair');

  return jsonb_build_object(
    'total_sales', v_total_sales,
    'orders_count', v_orders_count,
    'active_products', v_active_products,
    'low_stock_count', v_low_stock,
    'open_repairs', v_open_repairs
  );
end;
$$;
