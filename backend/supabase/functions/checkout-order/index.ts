import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { buildCorsHeaders } from '../_shared/cors.ts';

interface CheckoutItemInput {
  product_id: string;
  quantity: number;
}

Deno.serve(async (req: Request) => {
  const cors = buildCorsHeaders(req);
  if (!cors) {
    return new Response(JSON.stringify({ error: 'Origin not allowed' }), { status: 403 });
  }

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: cors });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: cors });
  }

  try {
    const idempotencyKey = req.headers.get('idempotency-key')?.trim();
    if (!idempotencyKey || idempotencyKey.length < 8) {
      return new Response(JSON.stringify({ error: 'Missing or invalid Idempotency-Key header' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    const body = await req.json();
    const customerName = String(body.customer_name ?? '').trim();
    const customerPhone = String(body.customer_phone ?? '').trim();
    const customerEmail = String(body.customer_email ?? '').trim();
    const deliveryAddress = String(body.delivery_address ?? '').trim();
    const deliveryLat = typeof body.delivery_lat === 'number' ? body.delivery_lat : null;
    const deliveryLng = typeof body.delivery_lng === 'number' ? body.delivery_lng : null;
    const paymentMethod = String(body.payment_method ?? 'pay_in_store');
    const items = Array.isArray(body.items) ? (body.items as CheckoutItemInput[]) : [];

    if (
      customerName.length < 2 ||
      !customerEmail.includes('@') ||
      customerPhone.replace(/\D/g, '').length < 10 ||
      deliveryAddress.length < 8 ||
      items.length === 0
    ) {
      return new Response(
        JSON.stringify({ error: 'Name, email, 10-digit mobile number, address, and items are required' }),
        { status: 400, headers: { ...cors, 'Content-Type': 'application/json' } }
      );
    }

    for (const item of items) {
      if (!item.product_id || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 5) {
        return new Response(JSON.stringify({ error: 'Item quantity must be an integer between 1 and 5' }), {
          status: 400,
          headers: { ...cors, 'Content-Type': 'application/json' }
        });
      }
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const authHeader = req.headers.get('authorization') ?? '';

    const supabase = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } }
    });

    const { data, error } = await supabase.rpc('checkout_order', {
      p_idempotency_key: idempotencyKey,
      p_customer_name: customerName,
      p_customer_phone: customerPhone,
      p_customer_email: customerEmail,
      p_delivery_address: deliveryAddress,
      p_delivery_lat: deliveryLat,
      p_delivery_lng: deliveryLng,
      p_payment_method: paymentMethod,
      p_items: items,
      p_tax_rate: 0
    });

    if (error) {
      return new Response(JSON.stringify({ error: 'Unable to complete checkout. Please verify items and try again.' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    return new Response(JSON.stringify(data), {
      status: 200,
      headers: { ...cors, 'Content-Type': 'application/json' }
    });
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid request payload' }), {
      status: 400,
      headers: { ...cors, 'Content-Type': 'application/json' }
    });
  }
});
