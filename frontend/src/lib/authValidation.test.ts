import { describe, expect, it } from 'vitest';
import { evaluatePasswordPolicy } from './authValidation';

describe('Customer password policy', () => {
  it('rejects weak passwords missing special chars, numbers, or uppercase', () => {
    expect(evaluatePasswordPolicy('simple12').isValid).toBe(false);
    expect(evaluatePasswordPolicy('SimplePass').isValid).toBe(false);
    expect(evaluatePasswordPolicy('Simple1!').isValid).toBe(true);
  });

  it('requires minimum 8 characters with uppercase, lowercase, number, and special char', () => {
    const res = evaluatePasswordPolicy('Bismilah@96');
    expect(res.minLength).toBe(true);
    expect(res.hasUppercase).toBe(true);
    expect(res.hasLowercase).toBe(true);
    expect(res.hasNumber).toBe(true);
    expect(res.hasSpecialChar).toBe(true);
    expect(res.isValid).toBe(true);
  });
});
