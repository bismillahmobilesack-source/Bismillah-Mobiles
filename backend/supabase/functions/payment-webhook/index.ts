import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const MAX_TIMESTAMP_AGE_MS = 5 * 60 * 1000;

async function verifyHmacSha256(secret: string, payload: string, signatureHex: string): Promise<boolean> {
  const keyData = new TextEncoder().encode(secret);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(payload));
  const computedHex = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  if (computedHex.length !== signatureHex.length) return false;
  let diff = 0;
  for (let i = 0; i < computedHex.length; i++) {
    diff |= computedHex.charCodeAt(i) ^ signatureHex.charCodeAt(i);
  }
  return diff === 0;
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  const webhookSecret = Deno.env.get('PAYMENT_WEBHOOK_SECRET');
  if (!webhookSecret) {
    return new Response(JSON.stringify({ error: 'Webhook secret not configured' }), { status: 500 });
  }

  const signature = req.headers.get('x-webhook-signature') ?? '';
  const timestampHeader = req.headers.get('x-webhook-timestamp') ?? '';
  const timestampMs = Number(timestampHeader);

  if (!Number.isFinite(timestampMs) || Math.abs(Date.now() - timestampMs) > MAX_TIMESTAMP_AGE_MS) {
    return new Response(JSON.stringify({ error: 'Stale or missing webhook timestamp' }), { status: 401 });
  }

  const rawBody = await req.text();
  const valid = await verifyHmacSha256(webhookSecret, `${timestampHeader}.${rawBody}`, signature);
  if (!valid) {
    return new Response(JSON.stringify({ error: 'Invalid webhook signature' }), { status: 401 });
  }

  const payload = JSON.parse(rawBody);
  const eventId = String(payload.event_id ?? '');
  const provider = String(payload.provider ?? 'gateway');
  const orderNumber = String(payload.order_number ?? '');

  if (!eventId || !orderNumber) {
    return new Response(JSON.stringify({ error: 'Missing event_id or order_number' }), { status: 400 });
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  // Idempotency guard
  const payloadHash = await sha256Hex(rawBody);
  const { error: dupError } = await supabase.from('webhook_events').insert({
    provider,
    event_id: eventId,
    payload_hash: payloadHash,
    status: 'processed'
  });

  if (dupError) {
    return new Response(JSON.stringify({ status: 'duplicate_ignored' }), { status: 200 });
  }

  await supabase
    .from('orders')
    .update({ payment_status: 'paid', status: 'confirmed', payment_ref: eventId })
    .eq('order_number', orderNumber);

  return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
});
