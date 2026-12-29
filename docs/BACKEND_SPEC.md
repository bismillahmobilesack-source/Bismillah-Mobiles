# Bismillah Mobiles — Backend Architecture Specification

Because this project uses **Vite + React + TypeScript** with **Supabase**, the backend layer is **Supabase Postgres + RLS + `SECURITY DEFINER` RPCs + Supabase Edge Functions**.

## 1. Surface Minimization & Strict Authorization
- Route all privileged mutations (`checkout`, `order creation`, `stock decrement`, `IMEI assignment`, `CRM edits`, `ledger postings`) through **Supabase Edge Functions** (`POST /functions/v1/...`) or **`SECURITY DEFINER` Postgres RPCs** with explicit `auth.uid()` and role checks.
- Keep `products` read-only for public clients via RLS; block direct client `INSERT`/`UPDATE`/`DELETE` on `orders`, `order_items`, `ledger_entries`, and `audit_logs`.
- Store `SUPABASE_SERVICE_ROLE_KEY` and webhook secrets only in Edge Function secrets—never in frontend `.env` or `dist/`.
- Lock Edge Function CORS headers to exact allowed origins (no `*` with credentials).
- Return uniform generic errors on failed logins/requests and strip stack traces in production.

## 2. Security & Integrity Controls
- **Auth & Sessions:** Use Supabase Auth salted password hashing + short-lived access tokens + refresh rotation + MFA for `OWNER`/`MANAGER` accounts.
- **Rate Limiting:** Throttle login, OTP, lookup, and checkout endpoints by IP + account/phone identifier with progressive backoff.
- **Quantity & Price Integrity:** Enforce Postgres `CHECK (quantity >= 1 AND quantity <= 5)` and recompute line totals, discounts, and optional GST server-side inside `checkout_order`—never trust client-sent prices.
- **Idempotency & Atomic Stock Locks:** Require `Idempotency-Key` on checkout and payment webhooks; wrap order creation + stock decrement / IMEI transition + ledger posting + audit log inside one Postgres transaction.
- **Upload Hardening:** Validate MIME types & magic bytes, enforce byte limits (5 MB), and keep private repair photos in private buckets (`repair-photos`).
- **Webhook & Replay Defense:** Verify HMAC-SHA256 signatures and reject timestamps older than 5 minutes.
- **Audit Logging:** Immutable `audit_logs` rows for role changes, price overrides, refunds, credit (`udhaar`) adjustments, and exports.

## 3. Backend Automations & Extras
- Scheduled alerts for low-stock SKUs, overdue repair ticket SLAs, and opt-in `udhaar` credit reminders.
- Rate-limited IMEI / ticket / order lookup endpoint masking buyer PII.
- Split-payment (`pay_in_store`, `upi`, `cash`, `card`, `udhaar`) and reversal/RMA ledger support.
