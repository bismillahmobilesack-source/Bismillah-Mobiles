import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { buildCorsHeaders } from '../_shared/cors.ts';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

function hasValidImageMagicBytes(bytes: Uint8Array, mime: string): boolean {
  if (bytes.length < 12) return false;
  if (mime === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mime === 'image/png') {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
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

  if (!profile || !['OWNER', 'MANAGER', 'TECHNICIAN'].includes(profile.role)) {
    return new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403, headers: cors });
  }

  const formData = await req.formData();
  const file = formData.get('file');
  const bucket = String(formData.get('bucket') ?? 'product-images');

  if (!(file instanceof File) || !['product-images', 'repair-photos'].includes(bucket)) {
    return new Response(JSON.stringify({ error: 'Invalid upload request' }), { status: 400, headers: cors });
  }

  if (!ALLOWED_MIME.has(file.type) || file.size > MAX_FILE_BYTES) {
    return new Response(JSON.stringify({ error: 'File must be JPEG/PNG/WebP and under 5 MB' }), {
      status: 400,
      headers: cors
    });
  }

  const buffer = new Uint8Array(await file.arrayBuffer());
  if (!hasValidImageMagicBytes(buffer, file.type)) {
    return new Response(JSON.stringify({ error: 'File signature does not match declared image type' }), {
      status: 400,
      headers: cors
    });
  }

  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const objectPath = `${userData.user.id}/${crypto.randomUUID()}.${ext}`;

  const supabaseAdmin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  const { error: uploadErr } = await supabaseAdmin.storage
    .from(bucket)
    .upload(objectPath, buffer, { contentType: file.type, upsert: false });

  if (uploadErr) {
    return new Response(JSON.stringify({ error: 'Upload failed' }), { status: 500, headers: cors });
  }

  return new Response(JSON.stringify({ bucket, path: objectPath }), {
    status: 200,
    headers: { ...cors, 'Content-Type': 'application/json' }
  });
});
