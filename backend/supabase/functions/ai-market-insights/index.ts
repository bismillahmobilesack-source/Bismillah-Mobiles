import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { buildCorsHeaders } from '../_shared/cors.ts';

Deno.serve(async (req: Request) => {
  const cors = buildCorsHeaders(req);
  if (!cors) return new Response(JSON.stringify({ error: 'Origin not allowed' }), { status: 403 });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: cors });

  const geminiKey = Deno.env.get('GEMINI_API_KEY')?.trim();
  if (!geminiKey) {
    return new Response(JSON.stringify({ error: 'GEMINI_API_KEY secret is not configured' }), {
      status: 500,
      headers: { ...cors, 'Content-Type': 'application/json' }
    });
  }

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
  const userPrompt = String(body.prompt ?? 'Summarize shop sales, stock, and repair queue.');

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

  const contextSummary = {
    shop: 'Bismilah Mobiles, No. 96 Bazaar Street, Acharapakkam',
    active_products: productsRes.data ?? [],
    recent_orders: ordersRes.data ?? [],
    recent_repairs: repairsRes.data ?? [],
    recent_ledger: ledgerRes.data ?? []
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
                  `You are the retail & service operations analyst for Bismilah Mobiles (Acharapakkam).\n` +
                  `Use ONLY the non-PII operational data below to answer the owner's request concisely with actionable bullet points.\n\n` +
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
    return new Response(JSON.stringify({ error: 'Gemini API request failed' }), {
      status: 502,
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

  return new Response(JSON.stringify({ analysis }), {
    status: 200,
    headers: { ...cors, 'Content-Type': 'application/json' }
  });
});
