/**
 * Lightweight AWS Signature Version 4 (SigV4) S3 helper for Supabase Edge Functions (Deno).
 * Reads AWS_REGION, AWS_S3_BUCKET, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY from Edge Function secrets.
 */

export interface AwsS3Config {
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export function getAwsS3Config(): AwsS3Config | null {
  const region = Deno.env.get('AWS_REGION')?.trim();
  const bucket = Deno.env.get('AWS_S3_BUCKET')?.trim();
  const accessKeyId = Deno.env.get('AWS_ACCESS_KEY_ID')?.trim();
  const secretAccessKey = Deno.env.get('AWS_SECRET_ACCESS_KEY')?.trim();

  if (!region || !bucket || !accessKeyId || !secretAccessKey) {
    return null;
  }
  return { region, bucket, accessKeyId, secretAccessKey };
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return toHex(hash);
}

async function hmacSha256(key: ArrayBuffer | Uint8Array, message: string): Promise<ArrayBuffer> {
  const rawKey = key instanceof Uint8Array ? key : new Uint8Array(key);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    rawKey,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(message));
}

async function getSigningKey(
  secretAccessKey: string,
  dateStamp: string,
  region: string,
  service: string
): Promise<ArrayBuffer> {
  const kDate = await hmacSha256(new TextEncoder().encode(`AWS4${secretAccessKey}`), dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  return hmacSha256(kService, 'aws4_request');
}

function formatAmzDates(date = new Date()): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8)
  };
}

function encodeS3Key(key: string): string {
  return key
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

/**
 * Uploads bytes directly to S3 using SigV4 signed PUT.
 */
export async function putObjectToS3(
  config: AwsS3Config,
  objectKey: string,
  body: Uint8Array,
  contentType: string
): Promise<{ ok: boolean; status: number; key: string }> {
  const host = `${config.bucket}.s3.${config.region}.amazonaws.com`;
  const canonicalUri = `/${encodeS3Key(objectKey)}`;
  const { amzDate, dateStamp } = formatAmzDates();
  const payloadHash = await sha256Hex(body);

  const canonicalHeaders =
    `content-type:${contentType}\n` +
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;

  const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = [
    'PUT',
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash
  ].join('\n');

  const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest)
  ].join('\n');

  const signingKey = await getSigningKey(config.secretAccessKey, dateStamp, config.region, 's3');
  const signature = toHex(await hmacSha256(signingKey, stringToSign));

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const res = await fetch(`https://${host}${canonicalUri}`, {
    method: 'PUT',
    headers: {
      'Content-Type': contentType,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: authorization
    },
    body
  });

  return { ok: res.ok, status: res.status, key: objectKey };
}

/**
 * Generates a short-lived pre-signed GET URL for private S3 objects (repair photos / backups).
 */
export async function createPresignedGetUrl(
  config: AwsS3Config,
  objectKey: string,
  expiresSeconds = 300
): Promise<string> {
  const host = `${config.bucket}.s3.${config.region}.amazonaws.com`;
  const canonicalUri = `/${encodeS3Key(objectKey)}`;
  const { amzDate, dateStamp } = formatAmzDates();
  const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;

  const queryParams = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${config.accessKeyId}/${credentialScope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(Math.max(60, Math.min(3600, expiresSeconds))),
    'X-Amz-SignedHeaders': 'host'
  });

  // Sort query parameters lexicographically as required by SigV4
  const sortedEntries = Array.from(queryParams.entries()).sort(([a], [b]) => a.localeCompare(b));
  const canonicalQuery = sortedEntries
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');

  const canonicalRequest = [
    'GET',
    canonicalUri,
    canonicalQuery,
    `host:${host}\n`,
    'host',
    'UNSIGNED-PAYLOAD'
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest)
  ].join('\n');

  const signingKey = await getSigningKey(config.secretAccessKey, dateStamp, config.region, 's3');
  const signature = toHex(await hmacSha256(signingKey, stringToSign));

  return `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}
