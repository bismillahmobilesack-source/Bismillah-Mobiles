import type { CartItem } from '../types/database';

export const MIN_ITEM_QUANTITY = 1;
export const MAX_ITEM_QUANTITY = 5;

export function clampOrderQuantity(rawQuantity: number): number {
  if (!Number.isFinite(rawQuantity)) return MIN_ITEM_QUANTITY;
  const rounded = Math.floor(rawQuantity);
  if (rounded < MIN_ITEM_QUANTITY) return MIN_ITEM_QUANTITY;
  if (rounded > MAX_ITEM_QUANTITY) return MAX_ITEM_QUANTITY;
  return rounded;
}

export function addItemToCart(cart: CartItem[], product: CartItem['product'], delta = 1): CartItem[] {
  const existing = cart.find((item) => item.product.id === product.id);
  if (!existing) {
    return [...cart, { product, quantity: clampOrderQuantity(delta) }];
  }
  const nextQty = clampOrderQuantity(existing.quantity + delta);
  return cart.map((item) =>
    item.product.id === product.id ? { ...item, quantity: nextQty } : item
  );
}

export function updateCartItemQuantity(
  cart: CartItem[],
  productId: string,
  nextQuantity: number
): CartItem[] {
  if (nextQuantity < MIN_ITEM_QUANTITY) {
    return cart.filter((item) => item.product.id !== productId);
  }
  const clamped = clampOrderQuantity(nextQuantity);
  return cart.map((item) =>
    item.product.id === productId ? { ...item, quantity: clamped } : item
  );
}

export interface InvoiceTotals {
  subtotal: number;
  taxRate: number;
  cgst: number;
  sgst: number;
  total: number;
}

/**
 * Computes retail totals. Non-GST by default (taxRate = 0),
 * with optional GST breakdown when enabled (e.g. taxRate = 18 -> 9% CGST + 9% SGST).
 */
export function calculateInvoiceTotals(cart: CartItem[], taxRate = 0): InvoiceTotals {
  const subtotal = Number(
    cart.reduce((sum, item) => sum + item.product.price * clampOrderQuantity(item.quantity), 0).toFixed(2)
  );
  const safeTaxRate = Math.max(0, Math.min(28, taxRate));
  const totalTax = Number(((subtotal * safeTaxRate) / 100).toFixed(2));
  const cgst = Number((totalTax / 2).toFixed(2));
  const sgst = Number((totalTax - cgst).toFixed(2));
  const total = Number((subtotal + cgst + sgst).toFixed(2));

  return { subtotal, taxRate: safeTaxRate, cgst, sgst, total };
}

export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2
  }).format(amount);
}
