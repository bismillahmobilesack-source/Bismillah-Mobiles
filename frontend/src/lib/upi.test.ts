import { describe, expect, it } from 'vitest';
import { buildGPayPaymentUri, buildUpiPaymentUri, isValidUpiId } from './upi';

describe('UPI & GPay payment link builder', () => {
  it('validates UPI IDs strictly', () => {
    expect(isValidUpiId('bismilahmobiles@okicici')).toBe(true);
    expect(isValidUpiId('8838269366@ybl')).toBe(true);
    expect(isValidUpiId('invalid-upi')).toBe(false);
  });

  it('builds valid UPI and GPay URIs with exact INR amount and order note', () => {
    const upi = buildUpiPaymentUri({
      upiId: 'bismilah@okaxis',
      merchantName: 'Bismilah Mobiles',
      amount: 1250,
      orderNumber: 'BM-261231-ABCDE'
    });
    expect(upi.startsWith('upi://pay?')).toBe(true);
    expect(upi).toContain('pa=bismilah%40okaxis');
    expect(upi).toContain('am=1250.00');
    expect(upi).toContain('cu=INR');

    const gpay = buildGPayPaymentUri({
      upiId: 'bismilah@okaxis',
      merchantName: 'Bismilah Mobiles',
      amount: 250,
      orderNumber: 'BM-1001'
    });
    expect(gpay.startsWith('tez://upi/pay?')).toBe(true);
    expect(gpay).toContain('am=250.00');
  });
});
