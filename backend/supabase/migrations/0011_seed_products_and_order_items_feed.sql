-- Bismilah Mobiles — Seed Starter Catalog Products & Include Order Items in Owner Feed
-- Idempotent migration: safe to re-run cleanly.

alter table public.products
  add column if not exists sub_category text not null default 'general';

insert into public.products (sku, name, category, sub_category, brand, specs, price, stock_qty, is_serialized, is_active)
values
  (
    'BM-DISP-01',
    'Original & In-Cell Mobile Display Replacement',
    'displays_glass',
    'mobile_display',
    'All Brands',
    '{"Service":"45-Min Fitting","Warranty":"In-Store Check"}'::jsonb,
    1250,
    12,
    false,
    true
  ),
  (
    'BM-UV-01',
    'UV Tempered Glass & Normal 11D Glass',
    'displays_glass',
    'uv_glass',
    'Universal',
    '{"Type":"UV & Normal Glass","Application":"Bubble-Free Cure"}'::jsonb,
    250,
    40,
    false,
    true
  ),
  (
    'BM-AUD-01',
    'Wireless Neckbands & TWS Earbuds',
    'audio',
    'earbuds',
    'Multi-Brand',
    '{"Audio":"Earbuds / Neckband","Charging":"Type-C Fast"}'::jsonb,
    699,
    15,
    false,
    true
  ),
  (
    'BM-BAT-01',
    'Mobile Batteries & Fast Chargers',
    'batteries',
    'mobile_battery',
    'All Brands',
    '{"Part":"Mobile Battery","Fitting":"Same-Day Service"}'::jsonb,
    650,
    18,
    false,
    true
  ),
  (
    'BM-KEY-01',
    'Keypad & Button Mobiles',
    'button_mobiles',
    'keypad_phone',
    'Multi-Brand',
    '{"SIM":"Dual SIM","Battery":"Long Standby"}'::jsonb,
    1199,
    9,
    true,
    true
  ),
  (
    'BM-ACC-01',
    'Wired Earphones, Cables & Back Cases',
    'accessories',
    'wired_earphones',
    'Multi-Brand',
    '{"Ports":"Type-C / 3.5mm","Quality":"Tested In Store"}'::jsonb,
    199,
    35,
    false,
    true
  )
on conflict (sku) do nothing;

-- Update Owner Operations Feed to include ordered items & payment_ref
create or replace function public.get_owner_operations_feed()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_role public.user_role := public.current_user_role();
  v_orders jsonb;
  v_repairs jsonb;
  v_ledger jsonb;
begin
  if v_actor is null or v_role not in ('OWNER', 'MANAGER', 'TECHNICIAN', 'CASHIER') then
    raise exception 'Unauthorized: staff role required';
  end if;

  select coalesce(jsonb_agg(row_to_json(o)), '[]'::jsonb)
  into v_orders
  from (
    select o.id, o.order_number, o.customer_name, o.customer_phone, o.customer_email,
           o.delivery_address, o.delivery_lat, o.delivery_lng,
           o.status, o.payment_method, o.payment_status, o.payment_ref, o.total_amount, o.created_at,
           coalesce(
             (
               select jsonb_agg(jsonb_build_object(
                 'product_name', oi.product_name,
                 'quantity', oi.quantity,
                 'unit_price', oi.unit_price
               ))
               from public.order_items oi
               where oi.order_id = o.id
             ),
             '[]'::jsonb
           ) as items
    from public.orders o
    order by o.created_at desc
    limit 25
  ) o;

  select coalesce(jsonb_agg(row_to_json(r)), '[]'::jsonb)
  into v_repairs
  from (
    select id, ticket_code, customer_name, customer_phone, device_brand, device_model,
           imei, issue_summary, status, estimated_cost, created_at
    from public.repair_tickets
    order by created_at desc
    limit 20
  ) r;

  if v_role in ('OWNER', 'MANAGER') then
    select coalesce(jsonb_agg(row_to_json(l)), '[]'::jsonb)
    into v_ledger
    from (
      select id, entry_date, entry_type, invoice_number, subtotal, tax_rate,
             cgst, sgst, total_amount, payment_mode, udhaar_balance, notes
      from public.ledger_entries
      order by created_at desc
      limit 25
    ) l;
  else
    v_ledger := '[]'::jsonb;
  end if;

  return jsonb_build_object(
    'orders', v_orders,
    'repairs', v_repairs,
    'ledger', v_ledger
  );
end;
$$;
