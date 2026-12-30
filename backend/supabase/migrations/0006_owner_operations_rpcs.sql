-- Bismilah Mobiles — Owner Operations RPCs (Orders, Repair Tickets, Ledger Feed)
-- Run after 0005_strict_owner_security.sql

-- ============================================================================
-- 1. Update Customer Order Status (OWNER / MANAGER / CASHIER)
-- ============================================================================
create or replace function public.update_order_status(
  p_order_id uuid,
  p_status public.order_status,
  p_payment_status public.payment_status default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_role public.user_role := public.current_user_role();
  v_order public.orders%rowtype;
begin
  if v_actor is null or v_role not in ('OWNER', 'MANAGER', 'CASHIER') then
    raise exception 'Unauthorized: staff role required';
  end if;

  update public.orders
  set status = p_status,
      payment_status = coalesce(p_payment_status, payment_status)
  where id = p_order_id
  returning * into v_order;

  if not found then
    raise exception 'Order not found';
  end if;

  insert into public.audit_logs (actor_id, actor_role, action, table_name, record_id, metadata)
  values (
    v_actor,
    v_role,
    'update_order_status',
    'orders',
    v_order.id,
    jsonb_build_object('order_number', v_order.order_number, 'status', v_order.status, 'payment_status', v_order.payment_status)
  );

  return to_jsonb(v_order);
end;
$$;

-- ============================================================================
-- 2. Create or Update Repair Ticket (OWNER / MANAGER / TECHNICIAN / CASHIER)
-- ============================================================================
create or replace function public.upsert_repair_ticket(
  p_ticket_code text default null,
  p_customer_name text default '',
  p_customer_phone text default '',
  p_device_brand text default '',
  p_device_model text default '',
  p_imei text default null,
  p_issue_summary text default '',
  p_status public.repair_status default 'received',
  p_estimated_cost numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_role public.user_role := public.current_user_role();
  v_code text;
  v_ticket public.repair_tickets%rowtype;
begin
  if v_actor is null or v_role not in ('OWNER', 'MANAGER', 'TECHNICIAN', 'CASHIER') then
    raise exception 'Unauthorized: staff role required';
  end if;

  if not public.check_rate_limit(v_actor::text, 'upsert_repair_ticket', 40, 60) then
    raise exception 'Rate limit exceeded for repair updates';
  end if;

  v_code := upper(trim(coalesce(nullif(p_ticket_code, ''), 'REP-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 5))));

  if length(trim(p_customer_name)) < 2 or length(regexp_replace(p_customer_phone, '\D', '', 'g')) < 10 then
    raise exception 'Valid customer name and 10-digit mobile number are required';
  end if;

  if length(trim(p_device_brand)) < 2 or length(trim(p_device_model)) < 1 or length(trim(p_issue_summary)) < 3 then
    raise exception 'Device brand, model, and issue summary are required';
  end if;

  insert into public.repair_tickets (
    ticket_code, customer_name, customer_phone, device_brand, device_model,
    imei, issue_summary, status, estimated_cost, assigned_to
  )
  values (
    v_code, trim(p_customer_name), trim(p_customer_phone), trim(p_device_brand), trim(p_device_model),
    nullif(trim(coalesce(p_imei, '')), ''), trim(p_issue_summary), p_status, p_estimated_cost, v_actor
  )
  on conflict (ticket_code) do update
  set status = excluded.status,
      estimated_cost = coalesce(excluded.estimated_cost, public.repair_tickets.estimated_cost),
      issue_summary = excluded.issue_summary
  returning * into v_ticket;

  insert into public.audit_logs (actor_id, actor_role, action, table_name, record_id, metadata)
  values (
    v_actor,
    v_role,
    'upsert_repair_ticket',
    'repair_tickets',
    v_ticket.id,
    jsonb_build_object('ticket_code', v_ticket.ticket_code, 'status', v_ticket.status)
  );

  return to_jsonb(v_ticket);
end;
$$;

-- ============================================================================
-- 3. Staff Operations Feed RPC (Orders, Repairs, Recent Ledger)
-- ============================================================================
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
    select id, order_number, customer_name, customer_phone, customer_email,
           delivery_address, delivery_lat, delivery_lng,
           status, payment_method, payment_status, total_amount, created_at
    from public.orders
    order by created_at desc
    limit 20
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
