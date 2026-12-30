-- Bismilah Mobiles — Customer Delivery Email & Live Location Address Fields
-- Run after 0003_backend_rpcs_and_hardening.sql

alter table public.orders
  add column if not exists customer_email text,
  add column if not exists delivery_address text,
  add column if not exists delivery_lat double precision,
  add column if not exists delivery_lng double precision;

drop function if exists public.checkout_order(text, text, text, public.payment_method, jsonb, numeric, text);

create or replace function public.checkout_order(
  p_idempotency_key text,
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text default null,
  p_delivery_address text default null,
  p_delivery_lat double precision default null,
  p_delivery_lng double precision default null,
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

  if p_customer_email is null or position('@' in trim(p_customer_email)) < 2 then
    raise exception 'Valid customer email is required';
  end if;

  if p_customer_phone is null or length(regexp_replace(p_customer_phone, '\D', '', 'g')) < 10 then
    raise exception 'Valid 10-digit phone number is required';
  end if;

  if p_delivery_address is null or length(trim(p_delivery_address)) < 8 then
    raise exception 'Delivery or pickup address is required';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Order must include at least one item';
  end if;

  v_order_number := 'BM-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));

  insert into public.orders (
    order_number, customer_id, customer_name, customer_phone, customer_email,
    delivery_address, delivery_lat, delivery_lng,
    payment_method, payment_status, subtotal, tax_rate, cgst, sgst, gstin, total_amount
  )
  values (
    v_order_number, v_actor, trim(p_customer_name), trim(p_customer_phone), trim(p_customer_email),
    trim(p_delivery_address), p_delivery_lat, p_delivery_lng,
    p_payment_method, 'pending', 0, v_safe_tax, 0, 0, p_gstin, 0
  )
  returning id into v_order_id;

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
