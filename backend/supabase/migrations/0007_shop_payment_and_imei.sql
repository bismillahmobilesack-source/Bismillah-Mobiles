-- Bismilah Mobiles — Shop UPI/GPay Config, Order UPI Ref & IMEI Stock RPCs
-- Run after 0006_owner_operations_rpcs.sql

-- ============================================================================
-- 1. Public-Read / Owner-Write Shop Payment Settings (Non-sensitive public UPI ID)
-- ============================================================================
create table if not exists public.shop_settings (
  id text primary key default 'default',
  upi_id text,
  upi_merchant_name text not null default 'Bismilah Mobiles',
  updated_at timestamptz not null default now()
);

alter table public.shop_settings enable row level security;

drop policy if exists "Public can read shop payment settings" on public.shop_settings;
create policy "Public can read shop payment settings"
  on public.shop_settings for select
  using (true);

insert into public.shop_settings (id, upi_id, upi_merchant_name)
values ('default', null, 'Bismilah Mobiles')
on conflict (id) do nothing;

create or replace function public.update_shop_upi_settings(
  p_upi_id text,
  p_merchant_name text default 'Bismilah Mobiles'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_role public.user_role := public.current_user_role();
  v_clean_upi text := trim(coalesce(p_upi_id, ''));
  v_row public.shop_settings%rowtype;
begin
  if v_actor is null or v_role not in ('OWNER', 'MANAGER') then
    raise exception 'Unauthorized: OWNER or MANAGER role required';
  end if;

  if v_clean_upi <> '' and v_clean_upi !~ '^[A-Za-z0-9.\-_]{2,64}@[A-Za-z0-9]{2,32}$' then
    raise exception 'Invalid UPI ID format (expected name@bank)';
  end if;

  insert into public.shop_settings (id, upi_id, upi_merchant_name, updated_at)
  values ('default', nullif(v_clean_upi, ''), coalesce(nullif(trim(p_merchant_name), ''), 'Bismilah Mobiles'), now())
  on conflict (id) do update
  set upi_id = excluded.upi_id,
      upi_merchant_name = excluded.upi_merchant_name,
      updated_at = now()
  returning * into v_row;

  insert into public.audit_logs (actor_id, actor_role, action, table_name, metadata)
  values (v_actor, v_role, 'update_shop_upi_settings', 'shop_settings', jsonb_build_object('upi_id_set', v_clean_upi <> ''));

  return to_jsonb(v_row);
end;
$$;

-- ============================================================================
-- 2. Customer UPI UTR Reference Submission (for Owner Verification)
-- ============================================================================
create or replace function public.submit_order_upi_ref(
  p_order_number text,
  p_upi_ref text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_clean_ref text := upper(trim(coalesce(p_upi_ref, '')));
  v_order public.orders%rowtype;
begin
  if v_actor is null then
    raise exception 'Sign in required to attach payment reference';
  end if;

  if length(v_clean_ref) < 6 or length(v_clean_ref) > 40 then
    raise exception 'Valid UPI transaction / UTR reference is required';
  end if;

  update public.orders
  set payment_ref = v_clean_ref,
      payment_method = 'upi'
  where order_number = trim(p_order_number)
    and customer_id = v_actor
  returning * into v_order;

  if not found then
    raise exception 'Order not found for current customer';
  end if;

  return jsonb_build_object(
    'order_number', v_order.order_number,
    'payment_ref', v_order.payment_ref,
    'payment_status', v_order.payment_status
  );
end;
$$;

-- ============================================================================
-- 3. Owner Serialized IMEI Stock RPC
-- ============================================================================
create or replace function public.upsert_inventory_imei(
  p_product_id uuid,
  p_imei_1 text default null,
  p_imei_2 text default null,
  p_serial_number text default null,
  p_status public.inventory_status default 'in_stock',
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_role public.user_role := public.current_user_role();
  v_item public.inventory_items%rowtype;
begin
  if v_actor is null or v_role not in ('OWNER', 'MANAGER', 'TECHNICIAN') then
    raise exception 'Unauthorized: staff role required';
  end if;

  insert into public.inventory_items (product_id, imei_1, imei_2, serial_number, status, notes)
  values (
    p_product_id,
    nullif(trim(coalesce(p_imei_1, '')), ''),
    nullif(trim(coalesce(p_imei_2, '')), ''),
    nullif(trim(coalesce(p_serial_number, '')), ''),
    p_status,
    nullif(trim(coalesce(p_notes, '')), '')
  )
  returning * into v_item;

  insert into public.audit_logs (actor_id, actor_role, action, table_name, record_id, metadata)
  values (v_actor, v_role, 'upsert_inventory_imei', 'inventory_items', v_item.id, jsonb_build_object('status', v_item.status));

  return to_jsonb(v_item);
end;
$$;
