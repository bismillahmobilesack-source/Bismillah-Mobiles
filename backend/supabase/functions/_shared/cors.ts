const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5174',
  'http://127.0.0.1:5174',
  'https://bismilla-mobiles.vercel.app',
  'https://bismillahmobilesack-source.github.io'
];

export function getAllowedOrigins(): string[] {
  const configured = Deno.env.get('ALLOWED_ORIGINS');
  if (!configured) return DEFAULT_ALLOWED_ORIGINS;
  const extra = configured
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  return Array.from(new Set([...DEFAULT_ALLOWED_ORIGINS, ...extra]));
}

export function buildCorsHeaders(req: Request): HeadersInit | null {
  const origin = req.headers.get('origin');
  const allowed = getAllowedOrigins();

  // Reject unknown browser origins strictly (no '*' with credentials)
  if (origin && !allowed.includes(origin)) {
    return null;
  }

  return {
    'Access-Control-Allow-Origin': origin ?? allowed[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, idempotency-key',
    'Vary': 'Origin'
  };
}
