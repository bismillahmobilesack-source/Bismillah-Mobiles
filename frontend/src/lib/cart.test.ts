import { describe, expect, it } from 'vitest';
import {
  MAX_ITEM_QUANTITY,
  MIN_ITEM_QUANTITY,
  addItemToCart,
  calculateInvoiceTotals,
  clampOrderQuantity,
  updateCartItemQuantity
} from './cart';
import type { Product } from '../types/database';

const sampleProduct: Product = {
  id: 'prod-uv-glass',
  sku: 'BM-UV-01',
  name: 'Curved UV Tempered Glass',
  category: 'displays_glass',
  brand: 'Bismilah Care',
  specs: { Type: 'UV Curated Glass', Fit: 'Curved Display' },
  price: 250,
  stock_qty: 20,
  is_serialized: false,
  image_url: null,
  is_active: true
};

describe('Order quantity bounds & invoice math', () => {
  it('clamps quantity strictly between 1 and 5', () => {
    expect(clampOrderQuantity(0)).toBe(MIN_ITEM_QUANTITY);
    expect(clampOrderQuantity(-4)).toBe(MIN_ITEM_QUANTITY);
    expect(clampOrderQuantity(3)).toBe(3);
    expect(clampOrderQuantity(9)).toBe(MAX_ITEM_QUANTITY);
  });

  it('caps cart quantity at 5 per item even across repeated adds', () => {
    let cart = addItemToCart([], sampleProduct, 4);
    cart = addItemToCart(cart, sampleProduct, 3);
    expect(cart).toHaveLength(1);
    expect(cart[0].quantity).toBe(5);
  });

  it('removes item when quantity drops below 1', () => {
    const cart = addItemToCart([], sampleProduct, 2);
    const updated = updateCartItemQuantity(cart, sampleProduct.id, 0);
    expect(updated).toHaveLength(0);
  });

  it('calculates non-GST receipt totals by default and supports optional 18% GST', () => {
    const cart = addItemToCart([], sampleProduct, 2);
    const nonGst = calculateInvoiceTotals(cart, 0);
    expect(nonGst).toEqual({
      subtotal: 500,
      taxRate: 0,
      cgst: 0,
      sgst: 0,
      total: 500
    });

    const withGst = calculateInvoiceTotals(cart, 18);
    expect(withGst).toEqual({
      subtotal: 500,
      taxRate: 18,
      cgst: 45,
      sgst: 45,
      total: 590
    });
  });
});
