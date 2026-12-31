import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { buildCorsHeaders } from '../_shared/cors.ts';

interface ProductRow {
  sku: string;
  name: string;
  category: string;
  price: number;
  stock_qty: number;
}

interface OrderRow {
  order_number: string;
  status: string;
  payment_method: string;
  total_amount: number;
  created_at: string;
}

interface RepairRow {
  ticket_code: string;
  device_brand: string;
  device_model: string;
  status: string;
  estimated_cost: number | null;
  created_at: string;
}

interface LedgerRow {
  entry_date: string;
  entry_type: string;
  total_amount: number;
  udhaar_balance: number;
}

function buildOperationalFallbackReport(
  userPrompt: string,
  products: ProductRow[],
  orders: OrderRow[],
  repairs: RepairRow[],
  ledger: LedgerRow[],
  reason: string
): string {
  const lowStock = products.filter((p) => Number(p.stock_qty) <= 5);
  const openRepairs = repairs.filter((r) => !['delivered', 'cancelled'].includes(r.status));
  const pendingOrders = orders.filter((o) => ['placed', 'confirmed', 'ready_for_pickup'].includes(o.status));
  const totalRevenue =
    orders.reduce((acc, o) => acc + Number(o.total_amount || 0), 0) +
    ledger.filter((l) => l.entry_type === 'sale' || l.entry_type === 'repair').reduce((a, l) => a + Number(l.total_amount || 0), 0);
  const totalUdhaar = ledger.reduce((acc, l) => acc + Number(l.udhaar_balance || 0), 0);

  const lines = [
    `Live Shop Analytics Summary (${reason})`,
    `Prompt: ${userPrompt}`,
    ``,
    `1. Sales & Orders Snapshot:`,
    `• Active SKU rows: ${products.length} | Recent customer orders: ${orders.length} (${pendingOrders.length} active/pending)`,
    `• Recorded sales + ledger inflow: INR ${totalRevenue.toFixed(0)} | Open Udhaar balance: INR ${totalUdhaar.toFixed(0)}`,
    ``,
    `2. Inventory & Low-Stock Alerts (<= 5 units):`,
    ...(lowStock.length > 0
      ? lowStock.slice(0, 6).map((p) => `• ${p.sku} — ${p.name} (${p.stock_qty} left, INR ${p.price})`)
      : [`• All ${products.length} active SKUs have healthy stock (> 5 units).`]),
    ``,
    `3. Service Centre & Repair Queue:`,
    `• Open repair tickets: ${openRepairs.length} out of ${repairs.length} recent tickets.`,
    ``,
    `4. Local Marketing Strategy (Acharapakkam):`,
    `• Bundle UV Tempered Glass + Fast Cable with display repairs and promote WhatsApp status updates for same-day service.`,
    `• Keep fast-moving 11D/UV glass and Type-C neckbands stocked ahead of weekend Bazaar Street footfall.`
  ];

  return lines.join('\n');
}

Deno.serve(async (req: Request) => {
  const cors = buildCorsHeaders(req);
  if (!cors) return new Response(JSON.stringify({ error: 'Origin not allowed' }), { status: 403 });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: cors });

  const authHeader = req.headers.get('authorization') ?? '';
  const supabaseUser = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: authHeader } } }
  );

  const { data: userData } = await supabaseUser.auth.getUser();
  if (!userData.user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: cors });
  }

  const { data: profile } = await supabaseUser
    .from('profiles')
    .select('role')
    .eq('id', userData.user.id)
    .maybeSingle();

  if (!profile || !['OWNER', 'MANAGER'].includes(profile.role)) {
    return new Response(JSON.stringify({ error: 'Forbidden: OWNER or MANAGER role required' }), {
      status: 403,
      headers: cors
    });
  }

  const body = await req.json().catch(() => ({}));
  const userPrompt = String(body.prompt ?? 'Summarize shop sales, stock, and repair queue.').trim();

  const supabaseAdmin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  const [productsRes, ordersRes, repairsRes, ledgerRes] = await Promise.all([
    supabaseAdmin.from('products').select('sku, name, category, price, stock_qty').eq('is_active', true),
    supabaseAdmin.from('orders').select('order_number, status, payment_method, total_amount, created_at').order('created_at', { ascending: false }).limit(25),
    supabaseAdmin.from('repair_tickets').select('ticket_code, device_brand, device_model, status, estimated_cost, created_at').order('created_at', { ascending: false }).limit(25),
    supabaseAdmin.from('ledger_entries').select('entry_date, entry_type, total_amount, udhaar_balance').order('entry_date', { ascending: false }).limit(30)
  ]);

  const products = (productsRes.data ?? []) as ProductRow[];
  const orders = (ordersRes.data ?? []) as OrderRow[];
  const repairs = (repairsRes.data ?? []) as RepairRow[];
  const ledger = (ledgerRes.data ?? []) as LedgerRow[];

  const geminiKey = Deno.env.get('GEMINI_API_KEY')?.trim();
  if (!geminiKey) {
    const analysis = buildOperationalFallbackReport(
      userPrompt,
      products,
      orders,
      repairs,
      ledger,
      'Live SQL Analytics Mode — set GEMINI_API_KEY secret in Supabase for AI narrative'
    );
    return new Response(JSON.stringify({ analysis, mode: 'sql_fallback' }), {
      status: 200,
      headers: { ...cors, 'Content-Type': 'application/json' }
    });
  }

  const contextSummary = {
    shop: 'Bismilah Mobiles, No. 96 Bazaar Street, Acharapakkam',
    active_products: products,
    recent_orders: orders,
    recent_repairs: repairs,
    recent_ledger: ledger
  };

  const geminiRes = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text:
                  `You are the retail, inventory & local marketing strategist for Bismilah Mobiles (No. 96 Bazaar Street, Acharapakkam).\n` +
                  `Use ONLY the non-PII operational data below to answer the owner's request with concise, practical bullet points.\n\n` +
                  `Owner request: ${userPrompt}\n\n` +
                  `Operational snapshot:\n${JSON.stringify(contextSummary)}`
              }
            ]
          }
        ]
      })
    }
  );

  if (!geminiRes.ok) {
    const analysis = buildOperationalFallbackReport(
      userPrompt,
      products,
      orders,
      repairs,
      ledger,
      `Live SQL Analytics Fallback (Gemini HTTP ${geminiRes.status} — verify GEMINI_API_KEY secret)`
    );
    return new Response(JSON.stringify({ analysis, mode: 'sql_fallback', gemini_status: geminiRes.status }), {
      status: 200,
      headers: { ...cors, 'Content-Type': 'application/json' }
    });
  }

  const geminiJson = await geminiRes.json();
  const analysis =
    geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text ??
    'No analysis generated.';

  await supabaseAdmin.from('audit_logs').insert({
    actor_id: userData.user.id,
    actor_role: profile.role,
    action: 'ai_market_insights',
    table_name: 'ledger_entries',
    metadata: { prompt_length: userPrompt.length }
  });

  return new Response(JSON.stringify({ analysis, mode: 'gemini-2.5-flash' }), {
    status: 200,
    headers: { ...cors, 'Content-Type': 'application/json' }
  });
});
