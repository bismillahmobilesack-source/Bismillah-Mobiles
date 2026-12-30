import { describe, expect, it } from 'vitest';
import {
  isBotHoneypotTriggered,
  isValidAddress,
  isValidEmail,
  isValidPhone,
  isValidSku,
  sanitizeText
} from './inputValidation';

describe('Strict form input validation & sanitization', () => {
  it('strips control characters and enforces max length', () => {
    expect(sanitizeText('  Hello\u0000World  ', 10)).toBe('HelloWorld');
  });

  it('validates emails, phones, SKUs, and addresses', () => {
    expect(isValidEmail('customer@bismilah.in')).toBe(true);
    expect(isValidEmail('bad-email')).toBe(false);

    expect(isValidPhone('8838269366')).toBe(true);
    expect(isValidPhone('+91 81108 92313')).toBe(true);
    expect(isValidPhone('12345')).toBe(false);

    expect(isValidSku('BM-UV-01')).toBe(true);
    expect(isValidSku('BAD SKU!@#')).toBe(false);

    expect(isValidAddress('No. 96, Bazaar Street, Acharapakkam')).toBe(true);
    expect(isValidAddress('Short')).toBe(false);
  });

  it('flags filled honeypot fields as automated bots', () => {
    expect(isBotHoneypotTriggered('')).toBe(false);
    expect(isBotHoneypotTriggered('http://spam-bot.example')).toBe(true);
  });
});
