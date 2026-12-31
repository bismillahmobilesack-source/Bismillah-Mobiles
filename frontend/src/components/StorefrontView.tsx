import { useDeferredValue, useEffect, useMemo, useState } from 'react';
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
  ArrowUpRight,
  LocateFixed,
  Lock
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
import type { CustomerSessionInfo } from '../App';
import { isValidAddress, isValidEmail, isValidPhone, sanitizeText } from '../lib/inputValidation';
import {
  buildGoogleMapsPinUrl,
  formatFallbackCoordsAddress,
  LocationError,
  requestBrowserPosition,
  reverseGeocodeCoords
} from '../lib/location';
import { UpiPaymentPanel } from './UpiPaymentPanel';
import type {
  CartItem,
  PaymentMethod,
  Product,
  ProductCategory
} from '../types/database';

interface StorefrontViewProps {
  customer: CustomerSessionInfo | null;
  onRequireSignIn: () => void;
}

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

const CATALOG_CACHE_KEY = 'bm_catalog_cache_v1';
const CATALOG_CACHE_TTL_MS = 60 * 1000;
const PAGE_SIZE = 12;

export function StorefrontView({ customer, onRequireSignIn }: StorefrontViewProps) {
  const [products, setProducts] = useState<Product[]>(STARTER_CATALOG);
  const [usingLiveDb, setUsingLiveDb] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const deferredQuery = useDeferredValue(searchQuery);
  const [activeCategory, setActiveCategory] = useState<ProductCategory | 'all'>('all');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [cart, setCart] = useState<CartItem[]>([]);

  // Compulsory Checkout & Delivery State
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryLat, setDeliveryLat] = useState<number | null>(null);
  const [deliveryLng, setDeliveryLng] = useState<number | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationNote, setLocationNote] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('upi');
  const [checkoutStatus, setCheckoutStatus] = useState<string | null>(null);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [shopUpiId, setShopUpiId] = useState<string | null>(
    ((import.meta.env.VITE_SHOP_UPI_ID as string | undefined) || '').trim() || null
  );
  const [shopUpiMerchant, setShopUpiMerchant] = useState('Bismilah Mobiles');
  const [pendingUpiOrder, setPendingUpiOrder] = useState<{ orderNumber: string; amount: number } | null>(null);

  useEffect(() => {
    if (!customer) return;
    if (customer.fullName && !customerName) setCustomerName(customer.fullName);
    if (customer.email && !customerEmail) setCustomerEmail(customer.email);
    if (customer.phone && !customerPhone) setCustomerPhone(customer.phone);
  }, [customer, customerName, customerEmail, customerPhone]);

  // Order & Repair Ticket lookup
  const [lookupCode, setLookupCode] = useState('');
  const [lookupResult, setLookupResult] = useState<LookupResponse | null>(null);
  const [lookingUp, setLookingUp] = useState(false);

  useEffect(() => {
    let cancelled = false;

    // Serve cached catalog immediately if fresh (< 60s) to reduce DB hits under traffic spikes
    try {
      const cachedRaw = window.sessionStorage.getItem(CATALOG_CACHE_KEY);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw) as {
          ts?: number;
          products?: Product[];
          upiId?: string | null;
          merchant?: string;
        };
        if (cached.ts && Date.now() - cached.ts < CATALOG_CACHE_TTL_MS && cached.products?.length) {
          setProducts(cached.products);
          setUsingLiveDb(true);
          if (cached.upiId) setShopUpiId(cached.upiId);
          if (cached.merchant) setShopUpiMerchant(cached.merchant);
          return;
        }
      }
    } catch {
      // Ignore storage errors
    }

    async function fetchCatalog() {
      if (!supabase) return;
      const [{ data, error }, { data: settingsData }] = await Promise.all([
        supabase
          .from('products')
          .select('id, sku, name, category, brand, specs, price, stock_qty, is_serialized, image_url, is_active')
          .eq('is_active', true)
          .order('created_at', { ascending: false })
          .limit(60),
        supabase
          .from('shop_settings')
          .select('upi_id, upi_merchant_name')
          .eq('id', 'default')
          .maybeSingle()
      ]);

      if (!cancelled && !error && data && data.length > 0) {
        const liveProducts = data as Product[];
        setProducts(liveProducts);
        setUsingLiveDb(true);
        try {
          window.sessionStorage.setItem(
            CATALOG_CACHE_KEY,
            JSON.stringify({
              ts: Date.now(),
              products: liveProducts,
              upiId: settingsData?.upi_id ?? null,
              merchant: settingsData?.upi_merchant_name ?? 'Bismilah Mobiles'
            })
          );
        } catch {
          // Ignore quota errors
        }
      }
      if (!cancelled && settingsData?.upi_id) {
        setShopUpiId(settingsData.upi_id);
        if (settingsData.upi_merchant_name) {
          setShopUpiMerchant(settingsData.upi_merchant_name);
        }
      }
    }
    fetchCatalog();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [activeCategory, deferredQuery]);

  const filteredProducts = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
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
  }, [products, deferredQuery, activeCategory]);

  const visibleProducts = useMemo(
    () => filteredProducts.slice(0, visibleCount),
    [filteredProducts, visibleCount]
  );

  const totals = useMemo(() => calculateInvoiceTotals(cart, 0), [cart]);

  async function handleDetectLiveLocation() {
    setLocating(true);
    setLocationNote('Tracking your live location...');

    try {
      const { lat, lng, accuracy } = await requestBrowserPosition();
      setDeliveryLat(lat);
      setDeliveryLng(lng);
      setLocationNote('Coordinates found. Looking up street address...');

      const accMeters = Math.round(accuracy);
      const resolvedAddress = await reverseGeocodeCoords(lat, lng);
      if (resolvedAddress) {
        setDeliveryAddress(resolvedAddress);
        setLocationNote(
          accMeters <= 100
            ? `Live GPS locked (±${accMeters}m accuracy).`
            : `Approximate network location (±${accMeters}m). Move near open sky and tap Track Live Location again, or verify GPS Pin.`
        );
      } else {
        setDeliveryAddress(formatFallbackCoordsAddress(lat, lng));
        setLocationNote(`GPS coordinates captured (±${accMeters}m). Please add your door/street details above.`);
      }
    } catch (err) {
      if (err instanceof LocationError) {
        setLocationNote(err.message);
      } else {
        setLocationNote('Unable to detect live location right now. Please enter your address manually.');
      }
    } finally {
      setLocating(false);
    }
  }

  async function handleCheckoutSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (cart.length === 0) return;

    if (!customer) {
      setCheckoutStatus('Please sign in and verify OTP before placing your order.');
      onRequireSignIn();
      return;
    }

    const cleanName = sanitizeText(customerName, 100);
    const cleanEmail = sanitizeText(customerEmail, 254);
    const cleanPhone = sanitizeText(customerPhone, 20);
    const cleanAddress = sanitizeText(deliveryAddress, 400);

    if (
      cleanName.length < 2 ||
      !isValidEmail(cleanEmail) ||
      !isValidPhone(cleanPhone) ||
      !isValidAddress(cleanAddress)
    ) {
      setCheckoutStatus('Valid Name, Email ID, 10-digit Mobile Number, and Address are all compulsory.');
      return;
    }

    setSubmittingOrder(true);
    setCheckoutStatus(null);

    try {
      if (!supabase) {
        setCheckoutStatus('Store database is currently unreachable. Please call 8838269366 / 8110892313.');
        return;
      }

      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      let resolvedItems = cart.map((item) => ({
        product_id: item.product.id,
        sku: item.product.sku,
        quantity: item.quantity
      }));

      // If any cart item came from cached starter showcase IDs, resolve live UUIDs by SKU
      if (!usingLiveDb || resolvedItems.some((item) => !uuidRegex.test(item.product_id))) {
        const skus = resolvedItems.map((i) => i.sku);
        const { data: liveRows, error: skuErr } = await supabase
          .from('products')
          .select('id, sku')
          .in('sku', skus)
          .eq('is_active', true);

        if (skuErr || !liveRows || liveRows.length === 0) {
          setCheckoutStatus('Unable to sync selected items with shop inventory. Refresh and try again.');
          return;
        }
        const skuMap = new Map(liveRows.map((row: { id: string; sku: string }) => [row.sku, row.id]));
        const mapped = resolvedItems.map((i) => ({
          product_id: uuidRegex.test(i.product_id) ? i.product_id : skuMap.get(i.sku) ?? '',
          quantity: i.quantity
        }));
        if (mapped.some((i) => !uuidRegex.test(i.product_id))) {
          setCheckoutStatus('One or more items are not synced in live shop stock yet. Refresh and retry.');
          return;
        }
        resolvedItems = mapped.map((i) => ({ ...i, sku: '' }));
        setUsingLiveDb(true);
      }

      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

      const itemsPayload = resolvedItems.map((item) => ({
        product_id: item.product_id,
        quantity: item.quantity
      }));

      let orderNumber = '';
      let finalTotal = totals.total;

      const { data: fnData, error: fnErr } = await supabase.functions.invoke('checkout-order', {
        headers: { 'Idempotency-Key': idempotencyKey },
        body: {
          customer_name: cleanName,
          customer_email: cleanEmail,
          customer_phone: cleanPhone,
          delivery_address: cleanAddress,
          delivery_lat: deliveryLat,
          delivery_lng: deliveryLng,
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
          p_customer_email: cleanEmail,
          p_delivery_address: cleanAddress,
          p_delivery_lat: deliveryLat,
          p_delivery_lng: deliveryLng,
          p_payment_method: paymentMethod,
          p_items: itemsPayload,
          p_tax_rate: 0
        });
        if (rpcErr || !rpcData?.order_number) {
          setCheckoutStatus(
            `Unable to save order to shop database (${rpcErr?.message ?? 'verify stock or sign in again'}).`
          );
          return;
        }
        orderNumber = rpcData.order_number;
        finalTotal = Number(rpcData.total_amount ?? totals.total);
      }

      try {
        window.sessionStorage.removeItem(CATALOG_CACHE_KEY);
      } catch {
        // Ignore storage errors
      }

      setCheckoutStatus(
        `Order ${orderNumber} saved (${paymentMethod.replace(/_/g, ' ').toUpperCase()}) for ${formatINR(finalTotal)}.`
      );
      if (paymentMethod === 'upi') {
        setPendingUpiOrder({ orderNumber, amount: finalTotal });
      } else {
        setPendingUpiOrder(null);
      }
      setCart([]);
    } catch {
      setCheckoutStatus('Unable to submit order right now. Please call 8838269366 / 8110892313.');
    } finally {
      setSubmittingOrder(false);
    }
  }

  async function handleSubmitOrderUtr(orderNumber: string, utr: string): Promise<boolean> {
    if (!supabase) return false;
    const { error } = await supabase.rpc('submit_order_upi_ref', {
      p_order_number: orderNumber,
      p_upi_ref: utr
    });
    return !error;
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
                width={864}
                height={1152}
                decoding="async"
                fetchPriority="high"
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
            <div className="product-grid-column">
              <div className="product-grid">
                {visibleProducts.map((product) => {
                  const inCart = cart.find((c) => c.product.id === product.id);
                  const qtyInCart = inCart?.quantity ?? 0;

                  return (
                    <article key={product.id} className="product-card">
                      {product.image_url && (
                        <div className="product-thumb-wrap">
                          <img
                            src={product.image_url}
                            alt={product.name}
                            width={400}
                            height={300}
                            loading="lazy"
                            decoding="async"
                            className="product-thumb-img"
                          />
                        </div>
                      )}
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

              {visibleCount < filteredProducts.length && (
                <div className="load-more-row">
                  <button
                    type="button"
                    className="btn-paper-secondary"
                    onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                  >
                    Show More ({filteredProducts.length - visibleCount} remaining)
                  </button>
                </div>
              )}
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
                {!customer && (
                  <div className="checkout-signin-notice">
                    <Lock size={15} />
                    <span>Sign in with Google or Email OTP to place your order.</span>
                    <button type="button" className="btn-link" onClick={onRequireSignIn}>
                      Sign In
                    </button>
                  </div>
                )}

                <input
                  type="text"
                  placeholder="Full name *"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  required
                />
                <input
                  type="email"
                  placeholder="Email ID *"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  required
                />
                <input
                  type="tel"
                  placeholder="10-digit mobile number *"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  required
                />

                <div className="address-field-wrap">
                  <div className="address-header-row">
                    <span className="address-label">Delivery / Pickup Address *</span>
                    <button
                      type="button"
                      className="locate-btn"
                      onClick={handleDetectLiveLocation}
                      disabled={locating}
                    >
                      <LocateFixed size={14} />
                      <span>{locating ? 'Locating...' : 'Track Live Location'}</span>
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    placeholder="House/Door no., street, Acharapakkam or use live location..."
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    required
                  />
                  {(locationNote || (deliveryLat !== null && deliveryLng !== null)) && (
                    <div className="location-meta-row">
                      {locationNote && <p className="location-note tabular-nums">{locationNote}</p>}
                      {deliveryLat !== null && deliveryLng !== null && (
                        <a
                          href={buildGoogleMapsPinUrl(deliveryLat, deliveryLng)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="location-pin-link"
                        >
                          View GPS Pin <ArrowUpRight size={12} />
                        </a>
                      )}
                    </div>
                  )}
                </div>

                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  aria-label="Payment method"
                >
                  <option value="upi">GPay / UPI (QR &amp; Instant Tap-to-Pay)</option>
                  <option value="pay_in_store">Pay in Store (Pickup)</option>
                  <option value="cash">Cash on Delivery / Pickup</option>
                </select>

                <button
                  type="submit"
                  className="btn-paper-primary btn-full"
                  disabled={cart.length === 0 || submittingOrder}
                >
                  {submittingOrder
                    ? 'Placing Order...'
                    : customer
                      ? 'Place Order'
                      : 'Sign In & Place Order'}
                </button>

                {checkoutStatus && (
                  <p className="status-feedback" role="status">
                    <CheckCircle2 size={15} />
                    <span>{checkoutStatus}</span>
                  </p>
                )}
              </form>

              {pendingUpiOrder && (
                <UpiPaymentPanel
                  orderNumber={pendingUpiOrder.orderNumber}
                  amount={pendingUpiOrder.amount}
                  upiId={shopUpiId}
                  merchantName={shopUpiMerchant}
                  onSubmitUtr={handleSubmitOrderUtr}
                />
              )}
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
