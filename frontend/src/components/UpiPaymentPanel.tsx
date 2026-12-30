import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, ExternalLink, QrCode, Smartphone } from 'lucide-react';
import { formatINR } from '../lib/cart';
import { buildGPayPaymentUri, buildUpiPaymentUri, isValidUpiId } from '../lib/upi';
import { sanitizeText } from '../lib/inputValidation';

interface UpiPaymentPanelProps {
  orderNumber: string;
  amount: number;
  upiId: string | null;
  merchantName: string;
  onSubmitUtr?: (orderNumber: string, utr: string) => Promise<boolean>;
}

export function UpiPaymentPanel({
  orderNumber,
  amount,
  upiId,
  merchantName,
  onSubmitUtr
}: UpiPaymentPanelProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [utrInput, setUtrInput] = useState('');
  const [utrSaving, setUtrSaving] = useState(false);
  const [utrStatus, setUtrStatus] = useState<string | null>(null);

  const validUpi = Boolean(upiId && isValidUpiId(upiId));

  const upiUri = validUpi
    ? buildUpiPaymentUri({
        upiId: upiId!,
        merchantName,
        amount,
        orderNumber
      })
    : '';

  const gpayUri = validUpi
    ? buildGPayPaymentUri({
        upiId: upiId!,
        merchantName,
        amount,
        orderNumber
      })
    : '';

  useEffect(() => {
    let cancelled = false;
    async function generateQr() {
      if (!validUpi || !upiUri) {
        setQrDataUrl(null);
        return;
      }
      try {
        const url = await QRCode.toDataURL(upiUri, {
          width: 220,
          margin: 2,
          color: {
            dark: '#123B32',
            light: '#FFFFFF'
          }
        });
        if (!cancelled) setQrDataUrl(url);
      } catch {
        if (!cancelled) setQrDataUrl(null);
      }
    }
    generateQr();
    return () => {
      cancelled = true;
    };
  }, [validUpi, upiUri]);

  async function handleUtrSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!onSubmitUtr) return;
    const cleanUtr = sanitizeText(utrInput, 40);
    if (cleanUtr.length < 6) {
      setUtrStatus('Enter your 12-digit UPI / GPay UTR reference number.');
      return;
    }
    setUtrSaving(true);
    setUtrStatus(null);
    try {
      const ok = await onSubmitUtr(orderNumber, cleanUtr);
      setUtrStatus(
        ok
          ? `Payment reference ${cleanUtr} attached to ${orderNumber}. Owner will verify shortly.`
          : 'Could not save reference automatically. Please share it on WhatsApp / at the counter.'
      );
      if (ok) setUtrInput('');
    } finally {
      setUtrSaving(false);
    }
  }

  return (
    <div className="upi-pay-box" aria-label="GPay and UPI payment panel">
      <div className="upi-pay-head">
        <div>
          <span className="paper-kicker">INSTANT UPI / GPAY PAYMENT</span>
          <h4>Order {orderNumber}</h4>
        </div>
        <strong className="price-value tabular-nums">{formatINR(amount)}</strong>
      </div>

      {!validUpi ? (
        <p className="studio-muted">
          Shop UPI ID is not configured yet. Ask the owner to add their UPI ID in Owner Studio, or pay at the counter (8838269366).
        </p>
      ) : (
        <>
          <div className="upi-qr-and-actions">
            {qrDataUrl ? (
              <div className="upi-qr-frame">
                <img src={qrDataUrl} alt={`UPI QR code for ${orderNumber}`} className="upi-qr-img" />
                <span className="upi-id-caption tabular-nums">{upiId}</span>
              </div>
            ) : (
              <div className="upi-qr-placeholder">
                <QrCode size={32} />
              </div>
            )}

            <div className="upi-tap-buttons">
              <a href={gpayUri} className="btn-paper-primary btn-full">
                <Smartphone size={16} />
                <span>Pay with GPay</span>
                <ExternalLink size={14} />
              </a>

              <a href={upiUri} className="btn-paper-secondary btn-full">
                <QrCode size={16} />
                <span>Pay with PhonePe / Paytm / UPI</span>
              </a>

              <p className="upi-note">
                Tap a button on mobile to open your UPI app with exact amount{' '}
                <strong className="tabular-nums">{formatINR(amount)}</strong>, or scan the QR code.
              </p>
            </div>
          </div>

          {onSubmitUtr && (
            <form onSubmit={handleUtrSubmit} className="upi-utr-form">
              <input
                type="text"
                placeholder="After paying, enter UPI UTR / Ref #"
                value={utrInput}
                onChange={(e) => setUtrInput(e.target.value)}
                className="tabular-nums"
              />
              <button type="submit" className="btn-paper-primary" disabled={utrSaving}>
                {utrSaving ? 'Saving...' : 'Submit UTR'}
              </button>
            </form>
          )}

          {utrStatus && (
            <p className="status-feedback" role="status">
              <CheckCircle2 size={15} />
              <span>{utrStatus}</span>
            </p>
          )}
        </>
      )}
    </div>
  );
}
