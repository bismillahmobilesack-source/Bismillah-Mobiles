import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildGoogleMapsPinUrl,
  formatFallbackCoordsAddress,
  requestBrowserPosition,
  reverseGeocodeCoords
} from './location';

describe('Live location reverse geocoding & high-accuracy GPS', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('uses Nominatim zoom=18 display_name when available', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        display_name: 'No. 96, Bazaar Street, Acharapakkam, Tamil Nadu 603301, India'
      })
    }) as unknown as typeof fetch;

    const result = await reverseGeocodeCoords(12.404, 79.818, mockFetch);
    expect(result).toBe('No. 96, Bazaar Street, Acharapakkam, Tamil Nadu 603301, India');
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('zoom=18'),
      expect.any(Object)
    );
  });

  it('falls back to BigDataCloud when Nominatim fails or rate-limits', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          locality: 'Acharapakkam',
          city: 'Acharapakkam',
          principalSubdivision: 'Tamil Nadu',
          postcode: '603301',
          countryName: 'India'
        })
      }) as unknown as typeof fetch;

    const result = await reverseGeocodeCoords(12.404, 79.818, mockFetch);
    expect(result).toBe('Acharapakkam, Tamil Nadu, 603301, India');
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('returns null when both geocoders fail and builds fallback/map helpers', async () => {
    const mockFetch = vi.fn().mockRejectedValue(new Error('Network down')) as unknown as typeof fetch;

    const result = await reverseGeocodeCoords(12.404, 79.818, mockFetch);
    expect(result).toBeNull();
    expect(formatFallbackCoordsAddress(12.404, 79.818)).toContain('12.40400, 79.81800');
    expect(buildGoogleMapsPinUrl(12.404, 79.818)).toContain('https://maps.google.com/?q=12.404000%2C79.818000');
  });

  it('waits past coarse ~1km reading to lock tightest GPS accuracy', async () => {
    vi.stubGlobal('window', { isSecureContext: true });
    vi.stubGlobal('navigator', {
      geolocation: {
        watchPosition: vi.fn((success: PositionCallback) => {
          // Simulate initial coarse network fix (~980m), followed by accurate GPS fix (~18m)
          success({ coords: { latitude: 12.412, longitude: 79.825, accuracy: 980 } } as GeolocationPosition);
          success({ coords: { latitude: 12.4041, longitude: 79.8182, accuracy: 18 } } as GeolocationPosition);
          return 1;
        }),
        clearWatch: vi.fn(),
        getCurrentPosition: vi.fn()
      }
    });

    const fix = await requestBrowserPosition();
    expect(fix.accuracy).toBe(18);
    expect(fix.lat).toBeCloseTo(12.4041, 4);
    expect(fix.lng).toBeCloseTo(79.8182, 4);
  });
});
