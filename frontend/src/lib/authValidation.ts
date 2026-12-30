export interface PasswordPolicyResult {
  minLength: boolean;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasNumber: boolean;
  hasSpecialChar: boolean;
  isValid: boolean;
}

export function evaluatePasswordPolicy(password: string): PasswordPolicyResult {
  const minLength = password.length >= 8;
  const hasUppercase = /[A-Z]/.test(password);
  const hasLowercase = /[a-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasSpecialChar = /[^A-Za-z0-9\s]/.test(password);

  return {
    minLength,
    hasUppercase,
    hasLowercase,
    hasNumber,
    hasSpecialChar,
    isValid: minLength && hasUppercase && hasLowercase && hasNumber && hasSpecialChar
  };
}

export const MAX_LOGIN_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MS = 2 * 60 * 1000;
export const CUSTOMER_LOCKOUT_KEY = 'bm_customer_login_attempts_v1';
export const OWNER_LOCKOUT_KEY = 'bm_owner_login_attempts_v1';

export interface LoginLockoutState {
  attempts: number;
  remainingAttempts: number;
  lockedUntil: number | null;
  isLocked: boolean;
}

export function getLoginLockoutState(
  now = Date.now(),
  storageKey = CUSTOMER_LOCKOUT_KEY
): LoginLockoutState {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) {
      return { attempts: 0, remainingAttempts: MAX_LOGIN_ATTEMPTS, lockedUntil: null, isLocked: false };
    }
    const parsed = JSON.parse(raw) as { attempts?: number; lockedUntil?: number | null };
    const lockedUntil = parsed.lockedUntil ?? null;
    if (lockedUntil && lockedUntil > now) {
      return {
        attempts: MAX_LOGIN_ATTEMPTS,
        remainingAttempts: 0,
        lockedUntil,
        isLocked: true
      };
    }
    if (lockedUntil && lockedUntil <= now) {
      window.localStorage.removeItem(storageKey);
      return { attempts: 0, remainingAttempts: MAX_LOGIN_ATTEMPTS, lockedUntil: null, isLocked: false };
    }
    const attempts = Math.max(0, Number(parsed.attempts ?? 0));
    return {
      attempts,
      remainingAttempts: Math.max(0, MAX_LOGIN_ATTEMPTS - attempts),
      lockedUntil: null,
      isLocked: false
    };
  } catch {
    return { attempts: 0, remainingAttempts: MAX_LOGIN_ATTEMPTS, lockedUntil: null, isLocked: false };
  }
}

export function recordFailedLoginAttempt(
  now = Date.now(),
  storageKey = CUSTOMER_LOCKOUT_KEY
): LoginLockoutState {
  const current = getLoginLockoutState(now, storageKey);
  if (current.isLocked) return current;

  const nextAttempts = current.attempts + 1;
  const lockedUntil = nextAttempts >= MAX_LOGIN_ATTEMPTS ? now + LOCKOUT_DURATION_MS : null;

  try {
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({ attempts: nextAttempts, lockedUntil })
    );
  } catch {
    // Ignore storage restriction
  }

  return {
    attempts: nextAttempts,
    remainingAttempts: Math.max(0, MAX_LOGIN_ATTEMPTS - nextAttempts),
    lockedUntil,
    isLocked: lockedUntil !== null
  };
}

export function clearLoginAttempts(storageKey = CUSTOMER_LOCKOUT_KEY): void {
  try {
    window.localStorage.removeItem(storageKey);
  } catch {
    // Ignore
  }
}
