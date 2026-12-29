import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

Deno.serve(async (req: Request) => {
  const cronSecret = Deno.env.get('CRON_SECRET');
  if (cronSecret && req.headers.get('x-cron-secret') !== cronSecret) {
    return new Response('Unauthorized', { status: 401 });
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  // 1. Low-stock check (<= 3 units)
  const { data: lowStock } = await supabase
    .from('products')
    .select('sku, name, stock_qty')
    .eq('is_active', true)
    .lte('stock_qty', 3);

  // 2. Repair tickets open > 48 hours
  const cutoffIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  const { data: overdueRepairs } = await supabase
    .from('repair_tickets')
    .select('ticket_code, device_brand, device_model, status')
    .in('status', ['received', 'diagnosing', 'waiting_parts', 'in_repair'])
    .lt('created_at', cutoffIso);

  // 3. Outstanding credit (udhaar) ledger entries
  const { data: udhaarEntries } = await supabase
    .from('ledger_entries')
    .select('invoice_number, udhaar_balance, entry_date')
    .gt('udhaar_balance', 0);

  return new Response(
    JSON.stringify({
      checked_at: new Date().toISOString(),
      low_stock_count: lowStock?.length ?? 0,
      overdue_repairs_count: overdueRepairs?.length ?? 0,
      open_udhaar_count: udhaarEntries?.length ?? 0
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
});
