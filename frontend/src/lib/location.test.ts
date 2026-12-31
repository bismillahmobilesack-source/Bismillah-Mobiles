import { describe, expect, it, vi } from 'vitest';
import {
  buildGoogleMapsPinUrl,
  formatFallbackCoordsAddress,
  reverseGeocodeCoords
} from './location';

describe('Live location reverse geocoding & helpers', () => {
  it('uses Nominatim display_name when available', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        display_name: 'No. 96, Bazaar Street, Acharapakkam, Tamil Nadu 603301, India'
      })
    }) as unknown as typeof fetch;

    const result = await reverseGeocodeCoords(12.404, 79.818, mockFetch);
    expect(result).toBe('No. 96, Bazaar Street, Acharapakkam, Tamil Nadu 603301, India');
    expect(mockFetch).toHaveBeenCalledTimes(1);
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
});
