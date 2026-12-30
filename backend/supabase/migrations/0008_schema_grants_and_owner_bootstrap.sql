-- Bismilah Mobiles — Explicit Schema Grants & Owner Bootstrap
-- IMPORTANT: Run this in Supabase SQL Editor with Role = "postgres" (not "authenticated").

-- ============================================================================
-- 1. Schema & Read Grants (RLS policies still enforce row-level security)
-- ============================================================================
grant usage on schema public to anon, authenticated;

grant select on public.products to anon, authenticated;
grant select on public.shop_settings to anon, authenticated;

grant select, update on public.profiles to authenticated;
grant select on public.orders, public.order_items, public.repair_tickets to authenticated;
grant select on public.inventory_items, public.ledger_entries, public.audit_logs to authenticated;

-- ============================================================================
-- 2. RPC Execution Grants
-- ============================================================================
grant execute on function public.lookup_repair_or_order(text) to anon, authenticated;

grant execute on function public.checkout_order(
  text, text, text, text, text, double precision, double precision,
  public.payment_method, jsonb, numeric, text
) to authenticated;

grant execute on function public.submit_order_upi_ref(text, text) to authenticated;
grant execute on function public.upsert_owner_product(text, text, text, text, text, numeric, integer, jsonb, text, boolean) to authenticated;
grant execute on function public.get_owner_dashboard_metrics() to authenticated;
grant execute on function public.get_owner_operations_feed() to authenticated;
grant execute on function public.update_order_status(uuid, public.order_status, public.payment_status) to authenticated;
grant execute on function public.upsert_repair_ticket(text, text, text, text, text, text, text, public.repair_status, numeric) to authenticated;
grant execute on function public.record_ledger_entry(public.ledger_entry_type, numeric, numeric, text, public.payment_method, numeric, uuid, uuid, text) to authenticated;
grant execute on function public.update_shop_upi_settings(text, text) to authenticated;
grant execute on function public.upsert_inventory_imei(uuid, text, text, text, public.inventory_status, text) to authenticated;

-- ============================================================================
-- 3. Bootstrap OWNER Profile for bismillahmobilesack@gmail.com
-- ============================================================================
insert into public.profiles (id, role, full_name, phone)
select id, 'OWNER'::public.user_role, 'Sadham Ussain', '8838269366'
from auth.users
where email = 'bismillahmobilesack@gmail.com'
on conflict (id) do update
set role = 'OWNER'::public.user_role;
