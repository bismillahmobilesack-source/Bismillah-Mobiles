import { useEffect, useMemo, useState } from 'react';
import {
  MapPin,
  Phone,
  Search,
  ShoppingBag,
  Wrench,
  CheckCircle2,
  Plus,
  Minus,
  Trash2,
  ArrowUpRight
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { CATEGORY_LABELS, SHOP_INFO, STARTER_CATALOG } from '../lib/catalog';
import {
  MAX_ITEM_QUANTITY,
  MIN_ITEM_QUANTITY,
  addItemToCart,
  calculateInvoiceTotals,
  formatINR,
  updateCartItemQuantity
} from '../lib/cart';
import type {
  CartItem,
  PaymentMethod,
  Product,
  ProductCategory
} from '../types/database';

interface LookupResponse {
  found: boolean;
  type?: 'order' | 'repair';
  ticket_code?: string;
  device?: string;
  issue_summary?: string;
  order_number?: string;
  status?: string;
  total_amount?: number;
  message?: string;
}

export function StorefrontView() {
  const [products, setProducts] = useState<Product[]>(STARTER_CATALOG);
  const [usingLiveDb, setUsingLiveDb] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<ProductCategory | 'all'>('all');
  const [cart, setCart] = useState<CartItem[]>([]);

  // Checkout state (Pay in Store / UPI / Cash MVP)
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('pay_in_store');
  const [checkoutStatus, setCheckoutStatus] = useState<string | null>(null);
  const [submittingOrder, setSubmittingOrder] = useState(false);

  // Order & Repair Ticket lookup
  const [lookupCode, setLookupCode] = useState('');
  const [lookupResult, setLookupResult] = useState<LookupResponse | null>(null);
  const [lookingUp, setLookingUp] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function fetchCatalog() {
      if (!supabase) return;
      const { data, error } = await supabase
        .from('products')
        .select('id, sku, name, category, brand, specs, price, stock_qty, is_serialized, image_url, is_active')
        .eq('is_active', true)
        .order('created_at', { ascending: false });

      if (!cancelled && !error && data && data.length > 0) {
        setProducts(data as Product[]);
        setUsingLiveDb(true);
      }
    }
    fetchCatalog();
    return () => {
      cancelled = true;
    };
  }, []);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const catMatch = activeCategory === 'all' || p.category === activeCategory;
      const specText = Object.values(p.specs || {}).join(' ').toLowerCase();
      const textMatch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        specText.includes(q);
      return catMatch && textMatch;
    });
  }, [products, searchQuery, activeCategory]);

  const totals = useMemo(() => calculateInvoiceTotals(cart, 0), [cart]);

  async function handleCheckoutSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (cart.length === 0) return;

    const cleanName = customerName.trim();
    const cleanPhone = customerPhone.trim();
    if (!cleanName || cleanPhone.replace(/\D/g, '').length < 10) {
      setCheckoutStatus('Please enter your name and a valid 10-digit mobile number.');
      return;
    }

    setSubmittingOrder(true);
    setCheckoutStatus(null);

    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

      let orderNumber = `BM-${Date.now().toString().slice(-6)}`;
      let finalTotal = totals.total;

      if (supabase && usingLiveDb) {
        const itemsPayload = cart.map((item) => ({
          product_id: item.product.id,
          quantity: item.quantity
        }));

        const { data: fnData, error: fnErr } = await supabase.functions.invoke('checkout-order', {
          headers: { 'Idempotency-Key': idempotencyKey },
          body: {
            customer_name: cleanName,
            customer_phone: cleanPhone,
            payment_method: paymentMethod,
            items: itemsPayload
          }
        });

        if (!fnErr && fnData?.order_number) {
          orderNumber = fnData.order_number;
          finalTotal = Number(fnData.total_amount ?? totals.total);
        } else {
          const { data: rpcData, error: rpcErr } = await supabase.rpc('checkout_order', {
            p_idempotency_key: idempotencyKey,
            p_customer_name: cleanName,
            p_customer_phone: cleanPhone,
            p_payment_method: paymentMethod,
            p_items: itemsPayload,
            p_tax_rate: 0
          });
          if (rpcErr) {
            setCheckoutStatus('Unable to complete checkout. Please verify stock or call 8838269366.');
            return;
          }
          if (rpcData?.order_number) {
            orderNumber = rpcData.order_number;
            finalTotal = Number(rpcData.total_amount ?? totals.total);
          }
        }
      }

      setCheckoutStatus(
        `Order ${orderNumber} reserved (${paymentMethod.replace(/_/g, ' ').toUpperCase()}) for ${formatINR(finalTotal)}. Pick up or pay at No. 96, Bazaar Street, Acharapakkam.`
      );
      setCart([]);
    } catch {
      setCheckoutStatus('Unable to submit order right now. Please call 8838269366 / 8110892313.');
    } finally {
      setSubmittingOrder(false);
    }
  }

  async function handleTrackerLookup(e: React.FormEvent) {
    e.preventDefault();
    const code = lookupCode.trim().toUpperCase();
    if (!code) return;

    setLookingUp(true);
    setLookupResult(null);

    try {
      if (!supabase) {
        setLookupResult({
          found: false,
          message: 'Connect Supabase & apply migrations to track live orders and repair tickets.'
        });
        return;
      }

      const { data, error } = await supabase.rpc('lookup_repair_or_order', { p_code: code });
      if (error || !data) {
        setLookupResult({
          found: false,
          message: 'Unable to check status right now. Please call 8838269366 / 8110892313.'
        });
        return;
      }

      setLookupResult(data as LookupResponse);
    } finally {
      setLookingUp(false);
    }
  }

  return (
    <div className="storefront">
      {/* Editorial Hero integrating real storefront photo & Acharapakkam details */}
      <section className="paper-hero">
        <div className="container hero-layout">
          <div className="hero-copy-col">
            <span className="paper-kicker">ACHARAPAKKAM · BAZAAR STREET · NO. 96</span>
            <h1 className="editorial-h1">
              Neighbourhood mobile sales, repairs &amp; everyday spares.
            </h1>
            <p className="editorial-lead">
              Owned by <strong>{SHOP_INFO.owner}</strong>. Visit {SHOP_INFO.name} for mobile displays, normal &amp; UV tempered glass, all-brand hardware &amp; software service, mobile batteries, earbuds, neckbands, button mobiles, and instant Airtel, Jio, BSNL &amp; Vi recharges.
            </p>

            <div className="hero-meta-strip">
              <a href="tel:8838269366" className="hairline-pill">
                <Phone size={15} />
                <span className="tabular-nums">8838269366</span>
              </a>
              <a href="tel:8110892313" className="hairline-pill">
                <Phone size={15} />
                <span className="tabular-nums">8110892313</span>
              </a>
              <a
                href={SHOP_INFO.mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hairline-pill hairline-pill--accent"
              >
                <MapPin size={15} />
                <span>Get Directions</span>
                <ArrowUpRight size={14} />
              </a>
            </div>

            <div className="network-bar" aria-label="Supported recharge networks">
              <span className="network-bar-label">Instant Recharge:</span>
              {SHOP_INFO.networks.map((net) => (
                <span key={net} className="network-tag">
                  {net}
                </span>
              ))}
            </div>
          </div>

          <figure className="shopfront-frame">
            <div className="shopfront-media">
              <img
                src="/images/shop-front.jpg"
                alt="Bismilah Mobiles storefront at No. 96 Bazaar Street, Acharapakkam"
                className="shopfront-img"
              />
            </div>
            <figcaption className="shopfront-caption">
              <span>{SHOP_INFO.address}</span>
              <span>{SHOP_INFO.tagline}</span>
            </figcaption>
          </figure>
        </div>
      </section>

      {/* Catalog + Cart Workbench */}
      <section id="catalog" className="paper-section">
        <div className="container">
          <div className="section-head-row">
            <div>
              <span className="paper-kicker">RETAIL CATALOGUE &amp; SERVICE CENTRE</span>
              <h2 className="editorial-h2">Browse Phones, Spares &amp; Repairs</h2>
            </div>
            <span className="db-status-pill">
              {usingLiveDb ? 'Live Supabase Inventory' : 'Starter Catalogue (Seed SQL to Sync)'}
            </span>
          </div>

          {/* Search & Spec Filter Bar */}
          <div className="catalog-controls">
            <div className="search-box">
              <Search size={17} />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search display, UV glass, earbuds, neckband, battery, button mobile..."
                aria-label="Search products and services"
              />
            </div>

            <div className="category-tabs" role="tablist" aria-label="Product categories">
              {(Object.keys(CATEGORY_LABELS) as Array<ProductCategory | 'all'>).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={activeCategory === cat}
                  className={`cat-tab ${activeCategory === cat ? 'is-active' : ''}`}
                  onClick={() => setActiveCategory(cat)}
                >
                  {CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>
          </div>

          <div className="catalog-cart-grid">
            {/* Product Grid */}
            <div className="product-grid">
              {filteredProducts.map((product) => {
                const inCart = cart.find((c) => c.product.id === product.id);
                const qtyInCart = inCart?.quantity ?? 0;

                return (
                  <article key={product.id} className="product-card">
                    <div className="product-card-top">
                      <span className="sku-tag tabular-nums">{product.sku}</span>
                      <span className="brand-tag">{product.brand}</span>
                    </div>

                    <h3 className="product-title">{product.name}</h3>

                    <dl className="spec-list">
                      {Object.entries(product.specs || {}).map(([k, v]) => (
                        <div key={k} className="spec-row">
                          <dt>{k}</dt>
                          <dd>{v}</dd>
                        </div>
                      ))}
                    </dl>

                    <div className="product-footer">
                      <div>
                        <span className="price-value tabular-nums">{formatINR(product.price)}</span>
                        <span className="stock-note tabular-nums">
                          {product.stock_qty > 0 ? `${product.stock_qty} available` : 'Out of stock'}
                        </span>
                      </div>

                      <button
                        type="button"
                        className="btn-paper-primary"
                        disabled={product.stock_qty <= 0 || qtyInCart >= MAX_ITEM_QUANTITY}
                        onClick={() => setCart((prev) => addItemToCart(prev, product, 1))}
                      >
                        <Plus size={15} />
                        <span>
                          {qtyInCart >= MAX_ITEM_QUANTITY
                            ? `Max ${MAX_ITEM_QUANTITY}`
                            : qtyInCart > 0
                              ? `Added (${qtyInCart})`
                              : 'Add to Order'}
                        </span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Order Bag & Checkout (Pay in Store / UPI / Cash) */}
            <aside className="cart-panel" aria-label="Order bag and checkout">
              <div className="cart-header">
                <div className="cart-title-row">
                  <ShoppingBag size={18} />
                  <h3>Your Order</h3>
                </div>
                <span className="qty-rule-note">
                  Qty {MIN_ITEM_QUANTITY}–{MAX_ITEM_QUANTITY} per item
                </span>
              </div>

              {cart.length === 0 ? (
                <p className="cart-empty">
                  Select displays, accessories, or mobiles from the catalogue to reserve for in-store pickup or delivery.
                </p>
              ) : (
                <ul className="cart-items-list">
                  {cart.map((item) => (
                    <li key={item.product.id} className="cart-item">
                      <div className="cart-item-info">
                        <strong>{item.product.name}</strong>
                        <span className="tabular-nums">
                          {formatINR(item.product.price)} × {item.quantity}
                        </span>
                      </div>

                      <div className="qty-controls">
                        <button
                          type="button"
                          aria-label={`Decrease quantity of ${item.product.name}`}
                          onClick={() =>
                            setCart((prev) =>
                              updateCartItemQuantity(prev, item.product.id, item.quantity - 1)
                            )
                          }
                        >
                          {item.quantity <= 1 ? <Trash2 size={14} /> : <Minus size={14} />}
                        </button>
                        <span className="tabular-nums">{item.quantity}</span>
                        <button
                          type="button"
                          aria-label={`Increase quantity of ${item.product.name}`}
                          disabled={item.quantity >= MAX_ITEM_QUANTITY}
                          onClick={() =>
                            setCart((prev) =>
                              updateCartItemQuantity(prev, item.product.id, item.quantity + 1)
                            )
                          }
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <div className="cart-totals">
                <div className="total-row">
                  <span>Subtotal (Non-GST Retail)</span>
                  <strong className="tabular-nums">{formatINR(totals.subtotal)}</strong>
                </div>
                <div className="total-row total-row--grand">
                  <span>Total Payable</span>
                  <strong className="tabular-nums">{formatINR(totals.total)}</strong>
                </div>
              </div>

              <form onSubmit={handleCheckoutSubmit} className="checkout-form">
                <input
                  type="text"
                  placeholder="Your full name"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  required
                />
                <input
                  type="tel"
                  placeholder="10-digit mobile number"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  required
                />
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  aria-label="Payment method"
                >
                  <option value="pay_in_store">Pay in Store (Pickup)</option>
                  <option value="upi">UPI at Counter</option>
                  <option value="cash">Cash on Pickup</option>
                </select>

                <button
                  type="submit"
                  className="btn-paper-primary btn-full"
                  disabled={cart.length === 0 || submittingOrder}
                >
                  {submittingOrder ? 'Placing Order...' : 'Reserve Order'}
                </button>

                {checkoutStatus && (
                  <p className="status-feedback" role="status">
                    <CheckCircle2 size={15} />
                    <span>{checkoutStatus}</span>
                  </p>
                )}
              </form>
            </aside>
          </div>
        </div>
      </section>

      {/* Order & Repair Ticket Tracker */}
      <section id="tracker" className="paper-section paper-section--alt">
        <div className="container tracker-card">
          <div className="tracker-copy">
            <span className="paper-kicker">SERVICE CENTRE &amp; ORDER TRACKING</span>
            <h2 className="editorial-h2">Check Repair Ticket or Order Status</h2>
            <p className="editorial-lead">
              Enter your repair ticket code (e.g., <code>REP-1024</code>) or order number (e.g., <code>BM-123456</code>).
            </p>
          </div>

          <form onSubmit={handleTrackerLookup} className="tracker-form">
            <div className="tracker-input-row">
              <Wrench size={17} />
              <input
                type="text"
                value={lookupCode}
                onChange={(e) => setLookupCode(e.target.value)}
                placeholder="Enter Ticket Code or Order Number"
                aria-label="Ticket code or order number"
              />
              <button type="submit" className="btn-paper-primary" disabled={lookingUp}>
                {lookingUp ? 'Checking...' : 'Check Status'}
              </button>
            </div>

            {lookupResult && (
              <div className="tracker-result" role="status">
                {lookupResult.found && lookupResult.type === 'repair' && (
                  <div>
                    <strong>
                      {lookupResult.ticket_code} — {lookupResult.device}
                    </strong>
                    <p>
                      Status: <strong>{String(lookupResult.status ?? '').replace(/_/g, ' ')}</strong> · Issue:{' '}
                      {lookupResult.issue_summary}
                    </p>
                  </div>
                )}
                {lookupResult.found && lookupResult.type === 'order' && (
                  <div>
                    <strong>{lookupResult.order_number}</strong>
                    <p className="tabular-nums">
                      Status: <strong>{lookupResult.status}</strong> · Amount:{' '}
                      {formatINR(Number(lookupResult.total_amount ?? 0))}
                    </p>
                  </div>
                )}
                {!lookupResult.found && <p>{lookupResult.message}</p>}
              </div>
            )}
          </form>
        </div>
      </section>
    </div>
  );
}
