const CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F]/g;

export function sanitizeText(value: string, maxLength = 200): string {
  return value.replace(CONTROL_CHARS_REGEX, '').trim().slice(0, maxLength);
}

export function isValidEmail(email: string): boolean {
  const clean = sanitizeText(email, 254);
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
}

export function isValidPhone(phone: string): boolean {
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 13;
}

export function isValidSku(sku: string): boolean {
  if (!sku.trim()) return true; // Optional (auto-generated server-side)
  return /^[A-Za-z0-9_-]{2,32}$/.test(sku.trim());
}

export function isValidAddress(address: string): boolean {
  const clean = sanitizeText(address, 400);
  return clean.length >= 8;
}

export function isBotHoneypotTriggered(honeypotValue: string): boolean {
  return honeypotValue.trim().length > 0;
}
