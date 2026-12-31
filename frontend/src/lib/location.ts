export type GeolocationFailureReason =
  | 'unsupported'
  | 'insecure_context'
  | 'permission_denied'
  | 'position_unavailable'
  | 'timeout';

export class LocationError extends Error {
  readonly reason: GeolocationFailureReason;

  constructor(reason: GeolocationFailureReason, message: string) {
    super(message);
    this.reason = reason;
  }
}

export function formatFallbackCoordsAddress(lat: number, lng: number): string {
  return `GPS Location: ${lat.toFixed(5)}, ${lng.toFixed(5)} (Please add door no. / street)`;
}

export function buildGoogleMapsPinUrl(lat: number, lng: number): string {
  return `https://maps.google.com/?q=${encodeURIComponent(`${lat.toFixed(6)},${lng.toFixed(6)}`)}`;
}

async function fetchJsonWithTimeout(
  url: string,
  fetchFn: typeof fetch,
  timeoutMs = 6000
): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

interface BigDataCloudResponse {
  locality?: string;
  city?: string;
  principalSubdivision?: string;
  postcode?: string;
  countryName?: string;
}

/**
 * Resolves GPS coordinates into a street/locality string using Nominatim first
 * and BigDataCloud client reverse-geocoding as a CORS-safe fallback.
 */
export async function reverseGeocodeCoords(
  lat: number,
  lng: number,
  fetchFn: typeof fetch = globalThis.fetch
): Promise<string | null> {
  const nominatimUrl =
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`;
  const nominatim = (await fetchJsonWithTimeout(nominatimUrl, fetchFn)) as
    | { display_name?: string }
    | null;

  if (nominatim?.display_name && nominatim.display_name.trim().length > 0) {
    return nominatim.display_name.trim();
  }

  const bigDataUrl =
    `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lng)}&localityLanguage=en`;
  const bigData = (await fetchJsonWithTimeout(bigDataUrl, fetchFn)) as
    | BigDataCloudResponse
    | null;

  if (bigData) {
    const rawParts = [
      bigData.locality,
      bigData.city,
      bigData.principalSubdivision,
      bigData.postcode,
      bigData.countryName
    ];
    const deduped: string[] = [];
    for (const part of rawParts) {
      const clean = part?.trim();
      if (clean && !deduped.includes(clean)) {
        deduped.push(clean);
      }
    }
    if (deduped.length > 0) {
      return deduped.join(', ');
    }
  }

  return null;
}

function getCurrentPositionPromise(options: PositionOptions): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

function mapPositionError(err: unknown): LocationError {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? (err as { code: number }).code
      : 0;

  if (code === 1) {
    return new LocationError(
      'permission_denied',
      'Location permission blocked. Allow Location in your browser site settings or enter your address manually.'
    );
  }
  if (code === 3) {
    return new LocationError(
      'timeout',
      'GPS timed out even on network fallback. Turn on device Location/GPS or type your address.'
    );
  }
  return new LocationError(
    'position_unavailable',
    'Location signal unavailable on this device right now. Please enter your address manually.'
  );
}

/**
 * Attempts high-accuracy GPS first, then automatically falls back to standard
 * network/Wi-Fi positioning so laptops and indoor phones succeed reliably.
 */
export async function requestBrowserPosition(): Promise<{ lat: number; lng: number }> {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    throw new LocationError(
      'insecure_context',
      'Live location requires HTTPS or localhost. Please open the HTTPS site or type your address.'
    );
  }

  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    throw new LocationError(
      'unsupported',
      'Live location is not supported by this browser. Please type your address.'
    );
  }

  try {
    const highAcc = await getCurrentPositionPromise({
      enableHighAccuracy: true,
      timeout: 8000,
      maximumAge: 60000
    });
    return { lat: highAcc.coords.latitude, lng: highAcc.coords.longitude };
  } catch (firstErr) {
    const mapped = mapPositionError(firstErr);
    if (mapped.reason === 'permission_denied') {
      throw mapped;
    }

    try {
      const standard = await getCurrentPositionPromise({
        enableHighAccuracy: false,
        timeout: 15000,
        maximumAge: 300000
      });
      return { lat: standard.coords.latitude, lng: standard.coords.longitude };
    } catch (secondErr) {
      throw mapPositionError(secondErr);
    }
  }
}
