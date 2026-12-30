-- Bismilah Mobiles — Backend Hardening, Transactional RPCs & Rate Limits
-- Run after 0002_rls_and_storage.sql

-- ============================================================================
-- 1. Tighten RLS: Block Direct Client Writes on Sensitive Tables
-- ============================================================================
drop policy if exists "Authenticated customers or cashiers create orders" on public.orders;
drop policy if exists "Staff update orders" on public.orders;
drop policy if exists "Customers or staff insert bounded order items" on public.order_items;
drop policy if exists "Owner or Manager reads and writes ledger" on public.ledger_entries;

-- Customers/staff read via RLS; all mutations go through SECURITY DEFINER RPCs or Edge Functions
drop policy if exists "Owner or Manager reads ledger only" on public.ledger_entries;
create policy "Owner or Manager reads ledger only"
  on public.ledger_entries for select
  using (public.is_owner_or_manager());

-- ============================================================================
-- 2. Rate Limiting & Idempotency Tables (No public client policies)
-- ============================================================================
create table if not exists public.rate_limits (
  id uuid primary key default gen_random_uuid(),
  identifier text not null,
  endpoint text not null,
  attempts integer not null default 1,
  window_start timestamptz not null default now(),
  locked_until timestamptz,
  unique (identifier, endpoint)
);

alter table public.rate_limits enable row level security;

create table if not exists public.idempotency_keys (
  key text primary key,
  endpoint text not null,
  actor_id uuid references public.profiles(id) on delete set null,
  response_json jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.idempotency_keys enable row level security;

-- ============================================================================
-- 3. Rate-Limit Helper (Sliding Window + Backoff)
-- ============================================================================
create or replace function public.check_rate_limit(
  p_identifier text,
  p_endpoint text,
  p_max_attempts integer default 15,
  p_window_seconds integer default 60
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.rate_limits%rowtype;
begin
  select * into v_row
  from public.rate_limits
  where identifier = p_identifier and endpoint = p_endpoint
  for update;

  if not found then
    insert into public.rate_limits(identifier, endpoint, attempts, window_start)
    values (p_identifier, p_endpoint, 1, now());
    return true;
  end if;

  if v_row.locked_until is not null and v_row.locked_until > now() then
    return false;
  end if;

  if v_row.window_start + make_interval(secs => p_window_seconds) < now() then
    update public.rate_limits
    set attempts = 1, window_start = now(), locked_until = null
    where id = v_row.id;
    return true;
  end if;

  if v_row.attempts >= p_max_attempts then
    update public.rate_limits
    set attempts = attempts + 1,
        locked_until = now() + interval '5 minutes'
    where id = v_row.id;
    return false;
  end if;

  update public.rate_limits
  set attempts = attempts + 1
  where id = v_row.id;
  return true;
end;
$$;

-- ============================================================================
-- 4. Transactional Checkout RPC (Server-Side Price & Stock Integrity)
-- ============================================================================
create or replace function public.checkout_order(
  p_idempotency_key text,
  p_customer_name text,
  p_customer_phone text,
  p_payment_method public.payment_method default 'pay_in_store',
  p_items jsonb default '[]'::jsonb,
  p_tax_rate numeric default 0.00,
  p_gstin text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing jsonb;
  v_actor uuid := auth.uid();
  v_order_id uuid;
  v_order_number text;
  v_item jsonb;
  v_product public.products%rowtype;
  v_qty integer;
  v_subtotal numeric(12, 2) := 0;
  v_safe_tax numeric(5, 2) := greatest(0, least(28, coalesce(p_tax_rate, 0)));
  v_total_tax numeric(12, 2) := 0;
  v_cgst numeric(12, 2) := 0;
  v_sgst numeric(12, 2) := 0;
  v_total numeric(12, 2) := 0;
begin
  if p_idempotency_key is null or length(trim(p_idempotency_key)) < 8 then
    raise exception 'Valid Idempotency-Key is required';
  end if;

  -- Return cached response if idempotency key already processed
  select response_json into v_existing
  from public.idempotency_keys
  where key = p_idempotency_key and endpoint = 'checkout_order';

  if found then
    return v_existing;
  end if;

  if not public.check_rate_limit(coalesce(v_actor::text, p_customer_phone), 'checkout_order', 10, 60) then
    raise exception 'Too many checkout attempts. Please wait a few minutes.';
  end if;

  if p_customer_name is null or length(trim(p_customer_name)) < 2 then
    raise exception 'Customer name is required';
  end if;

  if p_customer_phone is null or length(regexp_replace(p_customer_phone, '\D', '', 'g')) < 10 then
    raise exception 'Valid 10-digit phone number is required';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Order must include at least one item';
  end if;

  v_order_number := 'BM-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));

  insert into public.orders (
    order_number, customer_id, customer_name, customer_phone,
    payment_method, payment_status, subtotal, tax_rate, cgst, sgst, gstin, total_amount
  )
  values (
    v_order_number, v_actor, trim(p_customer_name), trim(p_customer_phone),
    p_payment_method, 'pending', 0, v_safe_tax, 0, 0, p_gstin, 0
  )
  returning id into v_order_id;

  -- Lock products, validate quantities (1..5), recompute prices server-side
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_qty := (v_item->>'quantity')::integer;
    if v_qty is null or v_qty < 1 or v_qty > 5 then
      raise exception 'Quantity per item must be between 1 and 5';
    end if;

    select * into v_product
    from public.products
    where id = (v_item->>'product_id')::uuid and is_active = true
    for update;

    if not found then
      raise exception 'One or more selected products are unavailable';
    end if;

    if v_product.stock_qty < v_qty then
      raise exception 'Insufficient stock for %', v_product.name;
    end if;

    update public.products
    set stock_qty = stock_qty - v_qty
    where id = v_product.id;

    insert into public.order_items (order_id, product_id, product_name, unit_price, quantity)
    values (v_order_id, v_product.id, v_product.name, v_product.price, v_qty);

    v_subtotal := v_subtotal + (v_product.price * v_qty);
  end loop;

  v_total_tax := round((v_subtotal * v_safe_tax) / 100.0, 2);
  v_cgst := round(v_total_tax / 2.0, 2);
  v_sgst := v_total_tax - v_cgst;
  v_total := v_subtotal + v_cgst + v_sgst;

  update public.orders
  set subtotal = v_subtotal,
      cgst = v_cgst,
      sgst = v_sgst,
      total_amount = v_total
  where id = v_order_id;

  insert into public.audit_logs (actor_id, actor_role, action, table_name, record_id, metadata)
  values (
    v_actor,
    public.current_user_role(),
    'checkout_order',
    'orders',
    v_order_id,
    jsonb_build_object('order_number', v_order_number, 'total_amount', v_total)
  );

  v_existing := jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'subtotal', v_subtotal,
    'cgst', v_cgst,
    'sgst', v_sgst,
    'total_amount', v_total,
    'payment_method', p_payment_method,
    'payment_status', 'pending'
  );

  insert into public.idempotency_keys (key, endpoint, actor_id, response_json)
  values (p_idempotency_key, 'checkout_order', v_actor, v_existing);

  return v_existing;
end;
$$;

-- ============================================================================
-- 5. Transactional Ledger Posting RPC (Staff Only)
-- ============================================================================
create or replace function public.record_ledger_entry(
  p_entry_type public.ledger_entry_type,
  p_subtotal numeric,
  p_tax_rate numeric default 0.00,
  p_gstin text default null,
  p_payment_mode public.payment_method default 'cash',
  p_udhaar_balance numeric default 0.00,
  p_reference_id uuid default null,
  p_customer_id uuid default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role public.user_role := public.current_user_role();
  v_safe_tax numeric(5, 2) := greatest(0, least(28, coalesce(p_tax_rate, 0)));
  v_total_tax numeric(12, 2);
  v_cgst numeric(12, 2);
  v_sgst numeric(12, 2);
  v_total numeric(12, 2);
  v_invoice_num text;
  v_entry_id uuid;
begin
  if auth.uid() is null or v_role not in ('OWNER', 'MANAGER', 'CASHIER') then
    raise exception 'Unauthorized: staff role required';
  end if;

  if p_subtotal < 0 or p_udhaar_balance < 0 then
    raise exception 'Amounts cannot be negative';
  end if;

  v_total_tax := round((p_subtotal * v_safe_tax) / 100.0, 2);
  v_cgst := round(v_total_tax / 2.0, 2);
  v_sgst := v_total_tax - v_cgst;
  v_total := p_subtotal + v_cgst + v_sgst;
  v_invoice_num := 'INV-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));

  insert into public.ledger_entries (
    entry_type, reference_id, customer_id, invoice_number,
    subtotal, tax_rate, cgst, sgst, gstin, total_amount,
    payment_mode, udhaar_balance, notes, created_by
  )
  values (
    p_entry_type, p_reference_id, p_customer_id, v_invoice_num,
    p_subtotal, v_safe_tax, v_cgst, v_sgst, p_gstin, v_total,
    p_payment_mode, p_udhaar_balance, p_notes, auth.uid()
  )
  returning id into v_entry_id;

  insert into public.audit_logs (actor_id, actor_role, action, table_name, record_id, metadata)
  values (
    auth.uid(), v_role, 'record_ledger_entry', 'ledger_entries', v_entry_id,
    jsonb_build_object('invoice_number', v_invoice_num, 'total_amount', v_total, 'udhaar_balance', p_udhaar_balance)
  );

  return v_entry_id;
end;
$$;

-- ============================================================================
-- 6. Rate-Limited Public Repair/Order Status Lookup (Masks PII)
-- ============================================================================
create or replace function public.lookup_repair_or_order(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_ticket public.repair_tickets%rowtype;
  v_order public.orders%rowtype;
begin
  if length(v_code) < 4 then
    return jsonb_build_object('found', false, 'message', 'Enter a valid ticket code or order number.');
  end if;

  if not public.check_rate_limit(coalesce(auth.uid()::text, 'anon_lookup'), 'lookup_repair_or_order', 25, 60) then
    raise exception 'Too many lookup requests. Please wait a minute.';
  end if;

  select * into v_ticket
  from public.repair_tickets
  where upper(ticket_code) = v_code or upper(coalesce(imei, '')) = v_code
  limit 1;

  if found then
    return jsonb_build_object(
      'found', true,
      'type', 'repair',
      'ticket_code', v_ticket.ticket_code,
      'device', v_ticket.device_brand || ' ' || v_ticket.device_model,
      'status', v_ticket.status,
      'issue_summary', v_ticket.issue_summary,
      'estimated_cost', v_ticket.estimated_cost,
      'updated_at', v_ticket.updated_at
    );
  end if;

  select * into v_order
  from public.orders
  where upper(order_number) = v_code
  limit 1;

  if found then
    return jsonb_build_object(
      'found', true,
      'type', 'order',
      'order_number', v_order.order_number,
      'status', v_order.status,
      'payment_method', v_order.payment_method,
      'payment_status', v_order.payment_status,
      'total_amount', v_order.total_amount,
      'created_at', v_order.created_at
    );
  end if;

  return jsonb_build_object('found', false, 'message', 'No matching order or repair ticket found.');
end;
$$;

-- ============================================================================
-- 7. Private Bucket for Sensitive Repair / Intake Photos
-- ============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'repair-photos',
  'repair-photos',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Staff read private repair photos" on storage.objects;
create policy "Staff read private repair photos"
  on storage.objects for select
  using (bucket_id = 'repair-photos' and public.is_staff());

drop policy if exists "Staff upload private repair photos" on storage.objects;
create policy "Staff upload private repair photos"
  on storage.objects for insert
  with check (bucket_id = 'repair-photos' and public.is_staff());
