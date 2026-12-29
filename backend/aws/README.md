# AWS S3 Storage & Scheduled Backups Setup

Supabase Postgres remains the **single source of truth** (no dual-master writes). AWS S3 is connected strictly via **Supabase Edge Functions** using SigV4 signing.

## 1. Create the S3 Bucket (AWS Console)
1. Create a private S3 bucket (e.g. `bismilah-mobiles-media-backups`) in `ap-south-1` (Mumbai) with **Block all public access = ON** by default.
2. Enable **Default Encryption (SSE-S3)** and **Bucket Versioning** (recommended for `backups/`).
3. Add a Lifecycle Rule to expire or archive `backups/` objects after 90/180 days as needed.

## 2. Create a Scoped IAM User
1. Create an IAM user (e.g. `bismilah-supabase-edge`) with programmatic access only.
2. Attach [iam-least-privilege-policy.json](./iam-least-privilege-policy.json) (replace `YOUR_BUCKET_NAME`).
3. Save the generated `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`.

## 3. Set Secrets in Supabase Edge Functions (Never in `frontend/.env`)
Run inside `backend/`:

```bash
supabase secrets set \
  AWS_REGION=ap-south-1 \
  AWS_S3_BUCKET=YOUR_BUCKET_NAME \
  AWS_ACCESS_KEY_ID=your_iam_access_key \
  AWS_SECRET_ACCESS_KEY=your_iam_secret_key \
  CRON_SECRET=your_random_cron_secret
```

## 4. Deploy the S3 Edge Functions
```bash
supabase functions deploy s3-media-upload
supabase functions deploy s3-backup-export
```

## 5. Schedule Nightly Backups
Trigger `POST https://cuxfbnjpmlkamrxjnege.supabase.co/functions/v1/s3-backup-export` with header `x-cron-secret: <CRON_SECRET>` using Supabase Scheduled Triggers (`pg_cron` + `pg_net`) or GitHub Actions cron.
