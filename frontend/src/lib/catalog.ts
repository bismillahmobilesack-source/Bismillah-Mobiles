import type { Product, ProductCategory } from '../types/database';

export const CATEGORY_LABELS: Record<ProductCategory | 'all', string> = {
  all: 'All Items',
  displays_glass: 'Displays & UV Glass',
  batteries: 'Mobile Batteries',
  audio: 'Earbuds & Neckbands',
  accessories: 'Chargers & Spares',
  button_mobiles: 'Button Mobiles',
  mobile_phones: 'Smartphones',
  recharge_sim: 'Recharge & SIMs'
};

export const SHOP_INFO = {
  name: 'Bismilah Mobiles',
  tagline: 'Sales, Service Centre & Accessories',
  owner: 'Sadham Ussain',
  address: 'No. 96, Bazaar Street, Acharapakkam - 603 301',
  phones: ['8838269366', '8110892313'],
  networks: ['Airtel', 'Jio', 'BSNL', 'Vodafone (Vi)'],
  mapsUrl:
    'https://www.google.com/maps/search/?api=1&query=No.+96,+Bazaar+Street,+Acharapakkam,+Tamil+Nadu+603301'
};

/**
 * Fallback showcase catalog used when Supabase products table is not yet seeded.
 * Replace/manage live items from the Owner Studio once migrations are applied.
 */
export const STARTER_CATALOG: Product[] = [
  {
    id: 'starter-1',
    sku: 'BM-DISP-01',
    name: 'Original & In-Cell Mobile Display Replacement',
    category: 'displays_glass',
    brand: 'All Brands',
    specs: { Service: '45-Min Fitting', Warranty: 'In-Store Check' },
    price: 1250,
    stock_qty: 12,
    is_serialized: false,
    image_url: null,
    is_active: true
  },
  {
    id: 'starter-2',
    sku: 'BM-UV-01',
    name: 'UV Tempered Glass & Normal 11D Glass',
    category: 'displays_glass',
    brand: 'Universal',
    specs: { Type: 'UV & Normal Glass', Application: 'Bubble-Free Cure' },
    price: 250,
    stock_qty: 40,
    is_serialized: false,
    image_url: null,
    is_active: true
  },
  {
    id: 'starter-3',
    sku: 'BM-AUD-01',
    name: 'Wireless Neckbands & TWS Earbuds',
    category: 'audio',
    brand: 'Multi-Brand',
    specs: { Audio: 'Earbuds / Neckband', Charging: 'Type-C Fast' },
    price: 699,
    stock_qty: 15,
    is_serialized: false,
    image_url: null,
    is_active: true
  },
  {
    id: 'starter-4',
    sku: 'BM-BAT-01',
    name: 'Mobile Batteries & Fast Chargers',
    category: 'batteries',
    brand: 'All Brands',
    specs: { Part: 'Mobile Battery', Fitting: 'Same-Day Service' },
    price: 650,
    stock_qty: 18,
    is_serialized: false,
    image_url: null,
    is_active: true
  },
  {
    id: 'starter-5',
    sku: 'BM-KEY-01',
    name: 'Keypad & Button Mobiles',
    category: 'button_mobiles',
    brand: 'Multi-Brand',
    specs: { SIM: 'Dual SIM', Battery: 'Long Standby' },
    price: 1199,
    stock_qty: 9,
    is_serialized: true,
    image_url: null,
    is_active: true
  },
  {
    id: 'starter-6',
    sku: 'BM-ACC-01',
    name: 'Wired Earphones, Cables & Back Cases',
    category: 'accessories',
    brand: 'Multi-Brand',
    specs: { Ports: 'Type-C / 3.5mm', Quality: 'Tested In Store' },
    price: 199,
    stock_qty: 35,
    is_serialized: false,
    image_url: null,
    is_active: true
  }
];
