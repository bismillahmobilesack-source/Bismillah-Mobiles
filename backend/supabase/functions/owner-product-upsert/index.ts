import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { buildCorsHeaders } from '../_shared/cors.ts';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

function hasValidImageMagicBytes(bytes: Uint8Array, mime: string): boolean {
  if (bytes.length < 12) return false;
  if (mime === 'image/jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mime === 'image/png') return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (mime === 'image/webp') {
    return (
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    );
  }
  return false;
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
    return new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403, headers: cors });
  }

  const formData = await req.formData();
  const sku = String(formData.get('sku') ?? '').trim();
  const name = String(formData.get('name') ?? '').trim();
  const category = String(formData.get('category') ?? '').trim();
  const subCategory = String(formData.get('sub_category') ?? 'general').trim();
  const brand = String(formData.get('brand') ?? 'Generic').trim();
  const price = Number(formData.get('price') ?? 0);
  const stockQty = Number(formData.get('stock_qty') ?? 0);
  const specsRaw = String(formData.get('specs') ?? '{}');
  const file = formData.get('file');

  let parsedSpecs: Record<string, string> = {};
  try {
    parsedSpecs = JSON.parse(specsRaw);
  } catch {
    parsedSpecs = {};
  }

  let publicImageUrl: string | null = null;

  if (file instanceof File && file.size > 0) {
    if (!ALLOWED_MIME.has(file.type) || file.size > MAX_FILE_BYTES) {
      return new Response(JSON.stringify({ error: 'Image must be JPEG/PNG/WebP under 5 MB' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    const buffer = new Uint8Array(await file.arrayBuffer());
    if (!hasValidImageMagicBytes(buffer, file.type)) {
      return new Response(JSON.stringify({ error: 'Invalid image file signature' }), {
        status: 400,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
    const path = `${userData.user.id}/${crypto.randomUUID()}.${ext}`;

    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    const { error: uploadErr } = await supabaseAdmin.storage
      .from('product-images')
      .upload(path, buffer, { contentType: file.type, upsert: false });

    if (uploadErr) {
      return new Response(JSON.stringify({ error: 'Image upload failed' }), {
        status: 500,
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    const { data: urlData } = supabaseAdmin.storage.from('product-images').getPublicUrl(path);
    publicImageUrl = urlData.publicUrl;
  }

  const { data: product, error: rpcErr } = await supabaseUser.rpc('upsert_owner_product', {
    p_sku: sku,
    p_name: name,
    p_category: category,
    p_sub_category: subCategory,
    p_brand: brand,
    p_price: price,
    p_stock_qty: stockQty,
    p_specs: parsedSpecs,
    p_image_url: publicImageUrl
  });

  if (rpcErr) {
    return new Response(JSON.stringify({ error: 'Unable to save product row' }), {
      status: 400,
      headers: { ...cors, 'Content-Type': 'application/json' }
    });
  }

  return new Response(JSON.stringify({ product }), {
    status: 200,
    headers: { ...cors, 'Content-Type': 'application/json' }
  });
});
