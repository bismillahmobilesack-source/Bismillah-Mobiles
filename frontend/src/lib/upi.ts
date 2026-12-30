export interface UpiPaymentParams {
  upiId: string;
  merchantName: string;
  amount: number;
  orderNumber: string;
  note?: string;
}

export function isValidUpiId(upiId: string): boolean {
  return /^[A-Za-z0-9.\-_]{2,64}@[A-Za-z0-9]{2,32}$/.test(upiId.trim());
}

export function buildUpiQuery({
  upiId,
  merchantName,
  amount,
  orderNumber,
  note
}: UpiPaymentParams): string {
  const safeAmount = Math.max(1, Number(amount || 0)).toFixed(2);
  const params = new URLSearchParams({
    pa: upiId.trim(),
    pn: merchantName.trim() || 'Bismilah Mobiles',
    am: safeAmount,
    cu: 'INR',
    tn: note ? note.trim() : `Bismilah Mobiles Order ${orderNumber}`
  });
  return params.toString();
}

export function buildUpiPaymentUri(params: UpiPaymentParams): string {
  return `upi://pay?${buildUpiQuery(params)}`;
}

export function buildGPayPaymentUri(params: UpiPaymentParams): string {
  return `tez://upi/pay?${buildUpiQuery(params)}`;
}
