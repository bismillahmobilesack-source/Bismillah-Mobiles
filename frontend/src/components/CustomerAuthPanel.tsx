import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  ShieldAlert,
  ShieldCheck,
  X
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  MAX_LOGIN_ATTEMPTS,
  clearLoginAttempts,
  evaluatePasswordPolicy,
  getLoginLockoutState,
  recordFailedLoginAttempt
} from '../lib/authValidation';
import {
  isBotHoneypotTriggered,
  isValidEmail,
  isValidPhone,
  sanitizeText
} from '../lib/inputValidation';

interface CustomerAuthPanelProps {
  isOpen: boolean;
  onClose: () => void;
  onAuthenticated: () => void;
}

type AuthMode = 'signin' | 'signup' | 'otp_request' | 'otp_verify';

export function CustomerAuthPanel({ isOpen, onClose, onAuthenticated }: CustomerAuthPanelProps) {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [otpType, setOtpType] = useState<'signup' | 'email'>('signup');

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [honeypot, setHoneypot] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [lockout, setLockout] = useState(() => getLoginLockoutState());
  const [secondsLeft, setSecondsLeft] = useState(0);

  const policy = evaluatePasswordPolicy(password);

  useEffect(() => {
    if (!lockout.isLocked || !lockout.lockedUntil) {
      setSecondsLeft(0);
      return;
    }
    const updateTimer = () => {
      const remaining = Math.max(0, Math.ceil((lockout.lockedUntil! - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining === 0) {
        setLockout(getLoginLockoutState());
      }
    };
    updateTimer();
    const id = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(id);
  }, [lockout]);

  if (!isOpen) return null;

  async function handleOAuthSignIn(provider: 'google' | 'apple') {
    if (!supabase) {
      setErrorMsg('Customer sign-in service is temporarily unavailable.');
      return;
    }
    setErrorMsg(null);
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: window.location.origin }
    });
    if (error) {
      setErrorMsg('Unable to start social sign-in. Please verify the provider is enabled or use Email OTP.');
    }
  }

  async function handlePasswordSignIn(e: React.FormEvent) {
    e.preventDefault();
    if (isBotHoneypotTriggered(honeypot)) return;
    if (!isValidEmail(email)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }
    const currentLock = getLoginLockoutState();
    setLockout(currentLock);
    if (currentLock.isLocked) {
      setErrorMsg('Too many failed sign-in attempts. Please wait for the cooldown timer.');
      return;
    }
    if (!supabase) {
      setErrorMsg('Customer sign-in service is temporarily unavailable.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setInfoMsg(null);

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password
      });

      if (error) {
        const nextLock = recordFailedLoginAttempt();
        setLockout(nextLock);
        if (nextLock.isLocked) {
          setErrorMsg('Sign-in temporarily locked for 2 minutes after 5 failed attempts.');
        } else {
          setErrorMsg(
            `Invalid email or password. ${nextLock.remainingAttempts} of ${MAX_LOGIN_ATTEMPTS} attempts remaining.`
          );
        }
        return;
      }

      clearLoginAttempts();
      setLockout(getLoginLockoutState());
      onAuthenticated();
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePasswordSignUp(e: React.FormEvent) {
    e.preventDefault();
    if (isBotHoneypotTriggered(honeypot)) return;
    const cleanName = sanitizeText(fullName, 100);
    const cleanEmail = sanitizeText(email, 254);
    const cleanPhone = sanitizeText(phone, 20);
    if (!policy.isValid) {
      setErrorMsg('Please meet all password requirements shown below the password field.');
      return;
    }
    if (cleanName.length < 2 || !isValidEmail(cleanEmail) || !isValidPhone(cleanPhone)) {
      setErrorMsg('Please provide your full name, valid email, and a 10-digit mobile number.');
      return;
    }
    if (!supabase) {
      setErrorMsg('Service unavailable. Please try again later.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setInfoMsg(null);

    try {
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          emailRedirectTo: window.location.origin,
          data: {
            full_name: cleanName,
            phone: cleanPhone
          }
        }
      });

      if (error) {
        const msg = error.message.toLowerCase();
        if (msg.includes('rate limit') || msg.includes('too many')) {
          setErrorMsg(
            'Supabase email limit reached (2 emails/hr on default SMTP). Use Continue with Google, wait an hour, or connect Custom SMTP in Supabase.'
          );
        } else if (msg.includes('already registered')) {
          setErrorMsg('An account with this email already exists. Please use Sign In or Continue with Google.');
        } else {
          setErrorMsg('Unable to create account with those details. Please try Sign In or Continue with Google.');
        }
        return;
      }

      if (data.session) {
        onAuthenticated();
        onClose();
        return;
      }

      setOtpType('signup');
      setMode('otp_verify');
      setInfoMsg(`Verification OTP sent to ${email.trim()}. Enter the 6-digit code from your email.`);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRequestEmailOtp(e: React.FormEvent) {
    e.preventDefault();
    if (isBotHoneypotTriggered(honeypot)) return;
    const cleanEmail = sanitizeText(email, 254);
    if (!isValidEmail(cleanEmail)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }
    if (!supabase) {
      setErrorMsg('Service unavailable. Please try again later.');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    setInfoMsg(null);

    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: cleanEmail,
        options: {
          emailRedirectTo: window.location.origin,
          shouldCreateUser: true,
          data: fullName.trim() ? { full_name: sanitizeText(fullName, 100), phone: sanitizeText(phone, 20) } : undefined
        }
      });

      if (error) {
        const msg = error.message.toLowerCase();
        if (msg.includes('rate limit') || msg.includes('too many') || msg.includes('seconds')) {
          setErrorMsg(
            'Email OTP limit reached on Supabase default SMTP (2/hr). Wait or use Continue with Google / Password Sign In.'
          );
        } else {
          setErrorMsg('Unable to send OTP right now. Check Supabase Email provider or use Continue with Google.');
        }
        return;
      }

      setOtpType('email');
      setMode('otp_verify');
      setInfoMsg(
        `Verification email sent to ${cleanEmail}. Enter the 6–8 digit code below (or click the link inside the email).`
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    if (isBotHoneypotTriggered(honeypot) || !supabase) return;

    const cleanToken = otpCode.replace(/\D/g, '').trim();
    if (cleanToken.length < 6) {
      setErrorMsg('Please enter the 6-digit verification OTP.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const { error } = await supabase.auth.verifyOtp({
        email: sanitizeText(email, 254),
        token: cleanToken,
        type: otpType
      });

      if (error) {
        setErrorMsg('Invalid or expired OTP code. Please check or request a new code.');
        return;
      }

      clearLoginAttempts();
      onAuthenticated();
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResendOtp() {
    if (!supabase || !isValidEmail(email)) return;
    setErrorMsg(null);
    setInfoMsg(null);

    if (otpType === 'signup') {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: sanitizeText(email, 254),
        options: { emailRedirectTo: window.location.origin }
      });
      if (error) setErrorMsg('Please wait or check Supabase email rate limit (2/hr on default SMTP).');
      else setInfoMsg('A fresh signup verification OTP/link was sent.');
    } else {
      const { error } = await supabase.auth.signInWithOtp({
        email: sanitizeText(email, 254),
        options: { emailRedirectTo: window.location.origin }
      });
      if (error) setErrorMsg('Please wait or check Supabase email rate limit (2/hr on default SMTP).');
      else setInfoMsg('A fresh login OTP/link was sent.');
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="auth-modal-title">
      <div className="auth-modal">
        <div className="auth-modal-header">
          <div>
            <span className="paper-kicker">CUSTOMER ACCOUNT · SUPABASE VERIFIED</span>
            <h2 id="auth-modal-title" className="auth-modal-title">
              {mode === 'signin' && 'Customer Sign In'}
              {mode === 'signup' && 'Create Customer Account'}
              {mode === 'otp_request' && 'Sign In with Supabase OTP'}
              {mode === 'otp_verify' && 'Verify Email OTP'}
            </h2>
          </div>
          <button type="button" className="icon-close-btn" onClick={onClose} aria-label="Close sign-in">
            <X size={18} />
          </button>
        </div>

        {/* Bot Honeypot Field (invisible to real users) */}
        <input
          type="text"
          name="website"
          value={honeypot}
          onChange={(e) => setHoneypot(e.target.value)}
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          style={{ position: 'absolute', left: '-9999px', width: '1px', height: '1px', opacity: 0 }}
        />

        {/* Google & Apple (iOS) OAuth Buttons */}
        <div className="oauth-stack">
          <button type="button" className="btn-google" onClick={() => handleOAuthSignIn('google')}>
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.5 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12S6.8 21.5 12 21.5c6.9 0 9.1-4.8 9.1-7.3 0-.5-.1-.9-.1-1.3H12z"
              />
            </svg>
            <span>Continue with Google</span>
          </button>

          <button type="button" className="btn-apple" onClick={() => handleOAuthSignIn('apple')}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z" />
            </svg>
            <span>Continue with Apple (iOS)</span>
          </button>
        </div>

        <div className="auth-divider">
          <span>or</span>
        </div>

        {mode !== 'otp_verify' && (
          <div className="auth-mode-tabs" role="tablist">
            <button
              type="button"
              className={`cat-tab ${mode === 'signin' ? 'is-active' : ''}`}
              onClick={() => {
                setMode('signin');
                setErrorMsg(null);
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              className={`cat-tab ${mode === 'signup' ? 'is-active' : ''}`}
              onClick={() => {
                setMode('signup');
                setErrorMsg(null);
              }}
            >
              Sign Up
            </button>
            <button
              type="button"
              className={`cat-tab ${mode === 'otp_request' ? 'is-active' : ''}`}
              onClick={() => {
                setMode('otp_request');
                setErrorMsg(null);
              }}
            >
              Email OTP
            </button>
          </div>
        )}

        {/* Lockout Banner */}
        {lockout.isLocked && mode === 'signin' && (
          <div className="auth-alert auth-alert--warn" role="alert">
            <ShieldAlert size={16} />
            <span className="tabular-nums">
              Sign-in limited after {MAX_LOGIN_ATTEMPTS} failed attempts. Try again in {secondsLeft}s or use Email OTP.
            </span>
          </div>
        )}

        {errorMsg && (
          <div className="auth-alert auth-alert--error" role="alert">
            <span>{errorMsg}</span>
          </div>
        )}

        {infoMsg && (
          <div className="auth-alert auth-alert--info" role="status">
            <span>{infoMsg}</span>
          </div>
        )}

        {/* SIGN IN FORM */}
        {mode === 'signin' && (
          <form onSubmit={handlePasswordSignIn} className="auth-form">
            <label className="auth-field">
              <span>Email ID</span>
              <div className="input-with-icon">
                <Mail size={16} />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  autoComplete="email"
                />
              </div>
            </label>

            <label className="auth-field">
              <span>Password</span>
              <div className="input-with-icon">
                <Lock size={16} />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  required
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  className="pw-eye-btn"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </label>

            <div className="pw-hint-row">
              <KeyRound size={14} />
              <span className="tabular-nums">
                Security limit: {lockout.remainingAttempts} of {MAX_LOGIN_ATTEMPTS} attempts available
              </span>
            </div>

            <button
              type="submit"
              className="btn-paper-primary btn-full"
              disabled={submitting || lockout.isLocked}
            >
              {submitting ? 'Signing In...' : 'Sign In'}
            </button>
          </form>
        )}

        {/* SIGN UP FORM WITH STRONG PASSWORD & PASSWORD ICONS BELOW */}
        {mode === 'signup' && (
          <form onSubmit={handlePasswordSignUp} className="auth-form">
            <div className="auth-two-col">
              <label className="auth-field">
                <span>Full Name</span>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your name"
                  required
                />
              </label>
              <label className="auth-field">
                <span>Mobile Number</span>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit mobile"
                  required
                />
              </label>
            </div>

            <label className="auth-field">
              <span>Email ID</span>
              <div className="input-with-icon">
                <Mail size={16} />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  autoComplete="email"
                />
              </div>
            </label>

            <label className="auth-field">
              <span>Create Special Password</span>
              <div className="input-with-icon">
                <Lock size={16} />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 8 chars, A-Z, 0-9 & @#$%"
                  required
                  autoComplete="new-password"
                />
                <button
                  type="button"
                  className="pw-eye-btn"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </label>

            {/* Password Icon Checklist Below Input */}
            <div className="pw-policy-box" aria-live="polite">
              <div className="pw-policy-head">
                <ShieldCheck size={15} />
                <span>Password Requirements</span>
              </div>
              <ul className="pw-policy-grid">
                <li className={policy.minLength ? 'is-met' : ''}>
                  {policy.minLength ? <CheckCircle2 size={14} /> : <Circle size={14} />}
                  <span>8+ characters</span>
                </li>
                <li className={policy.hasUppercase ? 'is-met' : ''}>
                  {policy.hasUppercase ? <CheckCircle2 size={14} /> : <Circle size={14} />}
                  <span>Uppercase (A–Z)</span>
                </li>
                <li className={policy.hasLowercase ? 'is-met' : ''}>
                  {policy.hasLowercase ? <CheckCircle2 size={14} /> : <Circle size={14} />}
                  <span>Lowercase (a–z)</span>
                </li>
                <li className={policy.hasNumber ? 'is-met' : ''}>
                  {policy.hasNumber ? <CheckCircle2 size={14} /> : <Circle size={14} />}
                  <span>Number (0–9)</span>
                </li>
                <li className={policy.hasSpecialChar ? 'is-met' : ''}>
                  {policy.hasSpecialChar ? <CheckCircle2 size={14} /> : <Circle size={14} />}
                  <span>Special char (!@#$%)</span>
                </li>
              </ul>
            </div>

            <button
              type="submit"
              className="btn-paper-primary btn-full"
              disabled={submitting || !policy.isValid}
            >
              {submitting ? 'Sending Verification OTP...' : 'Sign Up & Send OTP'}
            </button>
          </form>
        )}

        {/* SUPABASE EMAIL OTP REQUEST */}
        {mode === 'otp_request' && (
          <form onSubmit={handleRequestEmailOtp} className="auth-form">
            <label className="auth-field">
              <span>Email ID for Supabase OTP</span>
              <div className="input-with-icon">
                <Mail size={16} />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                />
              </div>
            </label>
            <button type="submit" className="btn-paper-primary btn-full" disabled={submitting}>
              {submitting ? 'Sending OTP...' : 'Send 6-Digit Verification OTP'}
            </button>
          </form>
        )}

        {/* SUPABASE OTP VERIFICATION */}
        {mode === 'otp_verify' && (
          <form onSubmit={handleVerifyOtp} className="auth-form">
            <label className="auth-field">
              <span>Enter 6-Digit Verification OTP</span>
              <div className="input-with-icon">
                <KeyRound size={16} />
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={8}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="123456"
                  className="tabular-nums"
                  required
                />
              </div>
            </label>

            <button type="submit" className="btn-paper-primary btn-full" disabled={submitting}>
              {submitting ? 'Verifying OTP...' : 'Verify OTP & Continue'}
            </button>

            <div className="otp-footer-actions">
              <button type="button" className="btn-link" onClick={handleResendOtp}>
                Resend OTP
              </button>
              <button
                type="button"
                className="btn-link"
                onClick={() => {
                  setMode('signin');
                  setErrorMsg(null);
                  setInfoMsg(null);
                }}
              >
                Back to Sign In
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
