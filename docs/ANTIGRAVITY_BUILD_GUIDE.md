# Bismillah Mobiles — Antigravity Build Specification

- **Repository:** https://github.com/bismillahmobilesack-source/Bismillah-Mobiles.git
- **Supabase Project URL:** https://cuxfbnjpmlkamrxjnege.supabase.co
- **Install Command (run inside project):**
  ```bash
  npm install @supabase/supabase-js @supabase/ssr
  ```

## Environment Variables (`.env.example`)
Do **not** commit real `.env` files to GitHub.

```env
VITE_SUPABASE_URL=[https://cuxfbnjpmlkamrxjnege.supabase.co](https://cuxfbnjpmlkamrxjnege.supabase.co)
VITE_SUPABASE_PUBLISHABLE_KEY=your_publishable_key_here
```

## Product Scope (Two Surfaces)
1. **Customer Shopping Web App**
   - Browse catalog, filter specs, add to cart, checkout, track orders, and check repair ticket status.
   - Strict quantity validation (`quantity >= 1`, max-per-order caps) on both UI and backend/DB constraints.
2. **Owner Upload, CRM & Accounting Studio**
   - Upload products, manage IMEI/serialized stock, upload/validate product images.
   - CRM for customer profiles, purchase/service history, and follow-ups.
   - Accounting ledger support (invoices, GST breakdown, payment modes, credit/udhaar tracking, audit logs).

## Security & Architecture Requirements
- **Authentication & Sessions:** Use Supabase Auth with role-based access control (RBAC) (`OWNER`, `MANAGER`, `TECHNICIAN`, `CASHIER`, `CUSTOMER`). No client-side custom E2EE password schemes; rely on standard salted password hashing via Auth provider.
- **Sign-In Abuse Protection:** Rate limiting, lockout/backoff on failed logins, short session lifetimes, MFA for staff accounts.
- **API & Data Boundaries:** Do not rely on "hiding APIs" in browser DevTools as security. Enforce RLS on all Postgres tables, validate inputs server-side, verify payment webhooks via HMAC signatures, and keep privileged mutations behind server/Edge functions.
- **Upload Hardening:** Validate file MIME types/magic bytes, enforce size limits, strip metadata where appropriate, and use scoped storage buckets.
- **Database Strategy:** Start with Supabase Postgres as the single source of truth. Only add AWS (S3/backups/Lambda bridge) if strictly needed for object storage, backups, or isolated integrations—avoid dual-master writes.

## UI Direction (Avoid "Generic AI" Look)
- Skip purple/blue AI gradients, glassmorphism clutter, and repetitive card templates.
- Use warm paper/off-white surfaces, crisp hairline borders, high-contrast typography, and tabular numerals (`tabular-nums`) for prices, IMEIs, and ledger totals.
- Give the shopping view an editorial retail rhythm and the owner studio a dense, utilitarian workbench layout.

## Antigravity Execution Order
1. Initialize repo structure with `.gitignore` protecting `.env` and `.env.local`.
2. Run `npm install @supabase/supabase-js @supabase/ssr` and create a single Supabase client helper (`src/lib/supabase.ts`).
3. Create SQL migrations for `profiles`, `products`, `inventory_items` (IMEI), `orders`, `order_items`, `repair_tickets`, `ledger_entries`, and `audit_logs` with RLS enabled.
4. Build the Customer Storefront with server/DB-enforced `quantity >= 1` guards.
5. Build the Owner Upload & CRM Studio behind auth + RBAC checks.
6. Add checkout/webhook idempotency tests and verify `dist/` contains no leaked secrets.