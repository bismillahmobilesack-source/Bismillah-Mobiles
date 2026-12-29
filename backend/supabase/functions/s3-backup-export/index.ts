import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { getAwsS3Config, putObjectToS3 } from '../_shared/aws-s3.ts';

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  const cronSecret = Deno.env.get('CRON_SECRET');
  if (!cronSecret || req.headers.get('x-cron-secret') !== cronSecret) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  const s3Config = getAwsS3Config();
  if (!s3Config) {
    return new Response(JSON.stringify({ error: 'AWS S3 secrets are not configured' }), { status: 500 });
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  const [productsRes, ordersRes, repairsRes, ledgerRes] = await Promise.all([
    supabase.from('products').select('id, sku, name, category, brand, price, stock_qty, is_active'),
    supabase.from('orders').select('id, order_number, status, payment_method, payment_status, subtotal, tax_rate, cgst, sgst, total_amount, created_at'),
    supabase.from('repair_tickets').select('id, ticket_code, device_brand, device_model, status, estimated_cost, final_cost, created_at, updated_at'),
    supabase.from('ledger_entries').select('id, entry_date, entry_type, invoice_number, subtotal, tax_rate, cgst, sgst, total_amount, payment_mode, udhaar_balance, created_at')
  ]);

  const now = new Date();
  const dateFolder = now.toISOString().slice(0, 10);
  const objectKey = `backups/${dateFolder}/bismilah-mobiles-snapshot-${now.getTime()}.json`;

  const snapshotPayload = {
    exported_at: now.toISOString(),
    source: 'supabase-postgres',
    counts: {
      products: productsRes.data?.length ?? 0,
      orders: ordersRes.data?.length ?? 0,
      repair_tickets: repairsRes.data?.length ?? 0,
      ledger_entries: ledgerRes.data?.length ?? 0
    },
    data: {
      products: productsRes.data ?? [],
      orders: ordersRes.data ?? [],
      repair_tickets: repairsRes.data ?? [],
      ledger_entries: ledgerRes.data ?? []
    }
  };

  const bodyBytes = new TextEncoder().encode(JSON.stringify(snapshotPayload, null, 2));
  const uploadResult = await putObjectToS3(s3Config, objectKey, bodyBytes, 'application/json');

  if (!uploadResult.ok) {
    return new Response(JSON.stringify({ error: 'Failed to write backup to S3', status: uploadResult.status }), {
      status: 502,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  await supabase.from('audit_logs').insert({
    action: 's3_backup_export',
    table_name: 'ledger_entries',
    metadata: { bucket: s3Config.bucket, key: objectKey, counts: snapshotPayload.counts }
  });

  return new Response(
    JSON.stringify({
      status: 'ok',
      bucket: s3Config.bucket,
      key: objectKey,
      counts: snapshotPayload.counts
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
});
