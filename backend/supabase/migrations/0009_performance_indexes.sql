-- Bismilah Mobiles — Read Performance Indexes for High-Traffic Storefront
-- Run in Supabase SQL Editor as postgres

create index if not exists idx_products_active_cat_created
  on public.products (category, created_at desc)
  where is_active = true;

create index if not exists idx_products_active_created
  on public.products (created_at desc)
  where is_active = true;
