import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Camera,
  ClipboardList,
  Layers,
  Lock,
  LogOut,
  PackagePlus,
  ShieldCheck,
  Sparkles,
  Upload
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatINR } from '../lib/cart';
import { CATEGORY_LABELS, STARTER_CATALOG } from '../lib/catalog';
import {
  MAX_LOGIN_ATTEMPTS,
  clearLoginAttempts,
  getLoginLockoutState,
  recordFailedLoginAttempt
} from '../lib/authValidation';
import { isValidEmail, isValidSku, sanitizeText } from '../lib/inputValidation';
import type { Product, ProductCategory, UserRole } from '../types/database';

const STAFF_ROLES: UserRole[] = ['OWNER', 'MANAGER', 'TECHNICIAN', 'CASHIER'];

const SUB_CATEGORIES_BY_CATEGORY: Record<ProductCategory, Array<{ value: string; label: string }>> = {
  displays_glass: [
    { value: 'tempered_glass', label: 'Tempered / Tumbler Glass (Normal)' },
    { value: 'uv_glass', label: 'UV Tempered Glass' },
    { value: 'mobile_display', label: 'Mobile Display / LCD' },
    { value: 'touch_glass', label: 'Touch Glass' }
  ],
  audio: [
    { value: 'earbuds', label: 'TWS Earbuds' },
    { value: 'neckbands', label: 'Wireless Neckbands' },
    { value: 'wired_earphones', label: 'Wired Earphones' }
  ],
  batteries: [
    { value: 'mobile_battery', label: 'Mobile Battery' },
    { value: 'power_bank', label: 'Power Bank' }
  ],
  accessories: [
    { value: 'charger_adapter', label: 'Fast Charger / Adapter' },
    { value: 'usb_cable', label: 'Charging Cable (Type-C / Micro)' },
    { value: 'case_cover', label: 'Back Case / Cover' }
  ],
  button_mobiles: [{ value: 'keypad_phone', label: 'Keypad / Button Mobile' }],
  mobile_phones: [{ value: 'smartphone', label: 'Smartphone' }],
  recharge_sim: [
    { value: 'recharge_plan', label: 'Mobile Recharge (Airtel/Jio/BSNL/Vi)' },
    { value: 'sim_card', label: 'New SIM / MNP' }
  ]
};

interface DashboardMetrics {
  total_sales: number;
  orders_count: number;
  active_products: number;
  low_stock_count: number;
  open_repairs: number;
}

export function OwnerStudioView() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<UserRole | null>(null);
  const [lockout, setLockout] = useState(() => getLoginLockoutState());

  // 4-item Taskbar
  const [activeTab, setActiveTab] = useState<'analytics' | 'upload' | 'inventory' | 'repairs'>('analytics');

  // Analytics & AI Market State
  const [metrics, setMetrics] = useState<DashboardMetrics>({
    total_sales: 0,
    orders_count: 0,
    active_products: STARTER_CATALOG.length,
    low_stock_count: 0,
    open_repairs: 0
  });
  const [aiPrompt, setAiPrompt] = useState(
    'Analyze sales performance, top-moving accessories (UV glass, earbuds, neckbands), and low-stock items.'
  );
  const [aiLoading, setAiLoading] = useState(false);
  const [aiReport, setAiReport] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  // Product Upload & Camera Capture State
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<ProductCategory>('displays_glass');
  const [subCategory, setSubCategory] = useState('tempered_glass');
  const [brand, setBrand] = useState('');
  const [price, setPrice] = useState('');
  const [stockQty, setStockQty] = useState('10');
  const [specNote, setSpecNote] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  // Inventory Rows grouped by category
  const [products, setProducts] = useState<Product[]>(STARTER_CATALOG);
  const [rowFilterCategory, setRowFilterCategory] = useState<ProductCategory | 'all'>('all');

  async function loadOwnerData() {
    if (!supabase) return;
    const [{ data: prodData }, { data: metricsData }] = await Promise.all([
      supabase
        .from('products')
        .select('id, sku, name, category, sub_category, brand, specs, price, stock_qty, is_serialized, image_url, is_active')
        .order('category', { ascending: true })
        .order('created_at', { ascending: false }),
      supabase.rpc('get_owner_dashboard_metrics')
    ]);

    if (prodData && prodData.length > 0) {
      setProducts(prodData as Product[]);
    }
    if (metricsData && typeof metricsData === 'object') {
      setMetrics(metricsData as DashboardMetrics);
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function checkSession() {
      if (!supabase) {
        setLoading(false);
        return;
      }
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      if (!cancelled && user) {
        setSessionEmail(user.email ?? null);
        const { data: profile } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', user.id)
          .maybeSingle();
        if (!cancelled) {
          const role = (profile?.role as UserRole) ?? 'CUSTOMER';
          setUserRole(role);
          if (STAFF_ROLES.includes(role)) {
            loadOwnerData();
          }
        }
      }
      if (!cancelled) setLoading(false);
    }
    checkSession();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const options = SUB_CATEGORIES_BY_CATEGORY[category];
    if (options && options.length > 0) {
      setSubCategory(options[0].value);
    }
  }, [category]);

  function handleFileChosen(file: File | undefined) {
    if (!file) return;
    setSelectedFile(file);
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
  }

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    if (!isValidEmail(email)) {
      setAuthError('Please enter a valid staff email.');
      return;
    }
    const currentLock = getLoginLockoutState();
    setLockout(currentLock);
    if (currentLock.isLocked) {
      setAuthError('Too many failed sign-in attempts. Wait 2 minutes before retrying.');
      return;
    }
    if (!supabase) {
      setAuthError('Service unavailable.');
      return;
    }
    setAuthError(null);
    const { data, error } = await supabase.auth.signInWithPassword({ email: sanitizeText(email, 254), password });
    if (error) {
      const nextLock = recordFailedLoginAttempt();
      setLockout(nextLock);
      setAuthError(
        nextLock.isLocked
          ? `Staff sign-in locked for 2 minutes after ${MAX_LOGIN_ATTEMPTS} failed attempts.`
          : `Invalid credentials (${nextLock.remainingAttempts} attempts left).`
      );
      return;
    }
    clearLoginAttempts();
    if (data.user) {
      setSessionEmail(data.user.email ?? null);
      const { data: profile } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', data.user.id)
        .maybeSingle();
      const role = (profile?.role as UserRole) ?? 'CUSTOMER';
      setUserRole(role);
      if (STAFF_ROLES.includes(role)) {
        loadOwnerData();
      }
    }
  }

  async function handleSignOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSessionEmail(null);
    setUserRole(null);
  }

  async function handleUploadProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;

    const cleanName = sanitizeText(name, 120);
    const cleanSku = sanitizeText(sku, 32);
    const cleanBrand = sanitizeText(brand, 60) || 'Generic';
    const numPrice = Number(price);
    const numStock = Number(stockQty);

    if (cleanName.length < 2 || !isValidSku(cleanSku) || !Number.isFinite(numPrice) || numPrice < 0 || numPrice > 1000000) {
      setUploadStatus('Enter a valid product name, SKU (letters/numbers/-/_), and price.');
      return;
    }

    setUploading(true);
    setUploadStatus(null);

    try {
      const specsObj = specNote.trim() ? { Details: sanitizeText(specNote, 180) } : {};
      const formData = new FormData();
      formData.append('sku', cleanSku);
      formData.append('name', cleanName);
      formData.append('category', category);
      formData.append('sub_category', subCategory);
      formData.append('brand', cleanBrand);
      formData.append('price', String(numPrice));
      formData.append('stock_qty', String(Math.max(0, Math.floor(numStock))));
      formData.append('specs', JSON.stringify(specsObj));
      if (selectedFile) {
        formData.append('file', selectedFile);
      }

      const { data: fnData, error: fnErr } = await supabase.functions.invoke('owner-product-upsert', {
        body: formData
      });

      if (!fnErr && fnData?.product) {
        setUploadStatus(
          `Saved "${cleanName}" into ${CATEGORY_LABELS[category]} (${subCategory.replace(/_/g, ' ')}) row.`
        );
      } else {
        const { error: rpcErr } = await supabase.rpc('upsert_owner_product', {
          p_sku: cleanSku,
          p_name: cleanName,
          p_category: category,
          p_sub_category: subCategory,
          p_brand: cleanBrand,
          p_price: numPrice,
          p_stock_qty: Math.max(0, Math.floor(numStock)),
          p_specs: specsObj,
          p_image_url: null
        });

        if (rpcErr) {
          setUploadStatus('Unable to save product. Verify OWNER/MANAGER role and database migrations.');
          return;
        }
        setUploadStatus(`Saved "${cleanName}" into ${CATEGORY_LABELS[category]} row via secure RPC.`);
      }

      setSku('');
      setName('');
      setBrand('');
      setPrice('');
      setStockQty('10');
      setSpecNote('');
      setSelectedFile(null);
      setPreviewUrl(null);
      await loadOwnerData();
    } finally {
      setUploading(false);
    }
  }

  async function handleRunAiInsights(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setAiLoading(true);
    setAiError(null);
    setAiReport(null);

    try {
      const { data, error } = await supabase.functions.invoke('ai-market-insights', {
        body: { prompt: aiPrompt.trim() }
      });
      if (error) {
        setAiError('Unable to run AI insights. Ensure ai-market-insights Edge Function and GEMINI_API_KEY secret are deployed.');
        return;
      }
      setAiReport(String(data?.analysis ?? 'No analysis returned.'));
    } catch {
      setAiError('Failed to connect to AI Market & Sales Edge Function.');
    } finally {
      setAiLoading(false);
    }
  }

  const groupedProducts = useMemo(() => {
    const filtered =
      rowFilterCategory === 'all'
        ? products
        : products.filter((p) => p.category === rowFilterCategory);

    const groups: Record<string, Product[]> = {};
    for (const item of filtered) {
      const key = item.category;
      if (!groups[key]) groups[key] = [];
      groups[key].push(item);
    }
    return groups;
  }, [products, rowFilterCategory]);

  if (loading) {
    return (
      <div className="container studio-shell">
        <p className="editorial-lead">Verifying staff session...</p>
      </div>
    );
  }

  if (!sessionEmail) {
    return (
      <div className="container studio-auth-wrap">
        <div className="studio-auth-card">
          <div className="studio-auth-head">
            <Lock size={18} />
            <h2>Owner &amp; Staff Studio Sign-In</h2>
          </div>
          <p className="studio-muted">
            Protected by Supabase Auth, strict RLS, rate-limited logins, and staff RBAC.
          </p>

          <form onSubmit={handleSignIn} className="studio-auth-form">
            <label>
              <span>Staff Email</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
              />
            </label>
            <label>
              <span>Password</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
            </label>
            {authError && <p className="studio-error">{authError}</p>}
            <button
              type="submit"
              className="btn-paper-primary btn-full"
              disabled={lockout.isLocked}
            >
              Sign In to Owner Studio
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (!userRole || !STAFF_ROLES.includes(userRole)) {
    return (
      <div className="container studio-auth-wrap">
        <div className="studio-auth-card">
          <div className="studio-auth-head">
            <ShieldCheck size={18} />
            <h2>Staff Role Required</h2>
          </div>
          <p className="studio-muted">
            Signed in as <strong>{sessionEmail}</strong> ({userRole ?? 'CUSTOMER'}). Only staff accounts can access the Owner Studio.
          </p>
          <button type="button" className="btn-paper-secondary" onClick={handleSignOut}>
            <LogOut size={15} />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="container studio-shell">
      <div className="studio-topbar">
        <div>
          <span className="paper-kicker">OWNER WORKBENCH · HARDENED API BOUNDARY</span>
          <h1 className="editorial-h2">Bismilah Mobiles — Owner Studio</h1>
        </div>
        <div className="studio-user-meta">
          <span className="role-badge">{userRole}</span>
          <span className="studio-muted">{sessionEmail}</span>
          <button type="button" className="btn-paper-secondary" onClick={handleSignOut}>
            <LogOut size={15} />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {/* Strictly 4 Taskbar Items */}
      <div className="studio-tabs" role="tablist" aria-label="Owner studio navigation">
        <button
          type="button"
          className={`cat-tab ${activeTab === 'analytics' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('analytics')}
        >
          <BarChart3 size={15} />
          <span>Analytics &amp; Market</span>
        </button>

        <button
          type="button"
          className={`cat-tab ${activeTab === 'upload' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('upload')}
        >
          <PackagePlus size={15} />
          <span>Upload Product</span>
        </button>

        <button
          type="button"
          className={`cat-tab ${activeTab === 'inventory' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('inventory')}
        >
          <Layers size={15} />
          <span>Inventory &amp; Rows</span>
        </button>

        <button
          type="button"
          className={`cat-tab ${activeTab === 'repairs' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('repairs')}
        >
          <ClipboardList size={15} />
          <span>Repairs &amp; Ledger</span>
        </button>
      </div>

      <div className="studio-panel">
        {/* 1. ANALYTICS & MARKET (Gemini AI + Live KPIs) */}
        {activeTab === 'analytics' && (
          <div className="ai-panel">
            <div className="kpi-grid">
              <div className="kpi-card">
                <span>Total Sales</span>
                <strong className="tabular-nums">{formatINR(metrics.total_sales)}</strong>
              </div>
              <div className="kpi-card">
                <span>Orders Placed</span>
                <strong className="tabular-nums">{metrics.orders_count}</strong>
              </div>
              <div className="kpi-card">
                <span>Active Catalogue Rows</span>
                <strong className="tabular-nums">{metrics.active_products}</strong>
              </div>
              <div className="kpi-card">
                <span>Low Stock / Open Repairs</span>
                <strong className="tabular-nums">
                  {metrics.low_stock_count} / {metrics.open_repairs}
                </strong>
              </div>
            </div>

            <div className="ai-box-divider">
              <h3>Market &amp; Sales Automation (Gemini AI)</h3>
              <p className="studio-muted">
                All queries run securely inside the <code>ai-market-insights</code> Edge Function—no AI or database secrets touch the browser.
              </p>

              <form onSubmit={handleRunAiInsights} className="ai-form">
                <textarea
                  rows={3}
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="Ask about sales trends, UV glass, earbuds, neckbands, or reorder priorities..."
                />
                <button type="submit" className="btn-paper-primary" disabled={aiLoading}>
                  <Sparkles size={15} />
                  <span>{aiLoading ? 'Analyzing Data...' : 'Analyze Market & Sales'}</span>
                </button>
              </form>

              {aiError && <p className="studio-error">{aiError}</p>}
              {aiReport && <pre className="ai-report-box">{aiReport}</pre>}
            </div>
          </div>
        )}

        {/* 2. UPLOAD PRODUCT (Camera Capture OR Photo Upload -> Separate Category Rows) */}
        {activeTab === 'upload' && (
          <form onSubmit={handleUploadProduct} className="upload-product-form">
            <h3>Add New Product to Separate Category Row</h3>
            <p className="studio-muted">
              Take a photo or upload an image, choose the exact category (e.g. Tempered Glass, UV Glass, Earbuds, Neckbands, Button Mobiles), and save securely through the Edge Function.
            </p>

            <div className="upload-media-row">
              <div className="upload-preview-box">
                {previewUrl ? (
                  <img src={previewUrl} alt="Product preview" className="upload-preview-img" />
                ) : (
                  <span className="studio-muted">No photo selected</span>
                )}
              </div>

              <div className="upload-capture-actions">
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  hidden
                  onChange={(e) => handleFileChosen(e.target.files?.[0])}
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  hidden
                  onChange={(e) => handleFileChosen(e.target.files?.[0])}
                />

                <button
                  type="button"
                  className="btn-paper-primary"
                  onClick={() => cameraInputRef.current?.click()}
                >
                  <Camera size={16} />
                  <span>Take Photo</span>
                </button>
                <button
                  type="button"
                  className="btn-paper-secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={16} />
                  <span>Upload Photo</span>
                </button>
              </div>
            </div>

            <div className="upload-fields-grid">
              <label className="auth-field">
                <span>Category (Database Group) *</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ProductCategory)}
                >
                  {(Object.keys(SUB_CATEGORIES_BY_CATEGORY) as ProductCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="auth-field">
                <span>Sub-Category Row *</span>
                <select value={subCategory} onChange={(e) => setSubCategory(e.target.value)}>
                  {SUB_CATEGORIES_BY_CATEGORY[category].map((sub) => (
                    <option key={sub.value} value={sub.value}>
                      {sub.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="auth-field">
                <span>Product Name *</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Boat Rockerz Neckband / 11D Tempered Glass"
                  required
                />
              </label>

              <label className="auth-field">
                <span>Brand</span>
                <input
                  type="text"
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  placeholder="e.g. Samsung, Boat, Realme"
                />
              </label>

              <label className="auth-field">
                <span>Price (INR) *</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="250"
                  required
                />
              </label>

              <label className="auth-field">
                <span>Stock Quantity *</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={stockQty}
                  onChange={(e) => setStockQty(e.target.value)}
                  required
                />
              </label>

              <label className="auth-field">
                <span>SKU (Optional — auto-generated if blank)</span>
                <input
                  type="text"
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  placeholder="BM-UV-09"
                />
              </label>

              <label className="auth-field">
                <span>Key Spec / Details</span>
                <input
                  type="text"
                  value={specNote}
                  onChange={(e) => setSpecNote(e.target.value)}
                  placeholder="e.g. Curved UV cure, Type-C fast charge"
                />
              </label>
            </div>

            <button type="submit" className="btn-paper-primary" disabled={uploading}>
              {uploading ? 'Uploading & Saving Row...' : 'Save Product to Database Row'}
            </button>

            {uploadStatus && <p className="status-feedback">{uploadStatus}</p>}
          </form>
        )}

        {/* 3. INVENTORY & ROWS (Category-Separated Database Rows) */}
        {activeTab === 'inventory' && (
          <div className="inventory-rows-wrap">
            <div className="inventory-rows-head">
              <div>
                <h3>Category-Separated Product Rows</h3>
                <p className="studio-muted">
                  Each item is arranged in its own category row (Tempered/UV Glass, Earbuds &amp; Neckbands, Batteries, Displays, Button Mobiles).
                </p>
              </div>
              <select
                value={rowFilterCategory}
                onChange={(e) => setRowFilterCategory(e.target.value as ProductCategory | 'all')}
                aria-label="Filter inventory rows by category"
              >
                {(Object.keys(CATEGORY_LABELS) as Array<ProductCategory | 'all'>).map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            {Object.entries(groupedProducts).map(([catKey, rows]) => (
              <div key={catKey} className="category-row-group">
                <h4 className="category-group-heading">
                  {CATEGORY_LABELS[catKey as ProductCategory] ?? catKey} ({rows.length})
                </h4>
                <div className="table-scroll">
                  <table className="owner-table">
                    <thead>
                      <tr>
                        <th>Photo</th>
                        <th>SKU</th>
                        <th>Product</th>
                        <th>Sub-Row</th>
                        <th>Price</th>
                        <th>Stock</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.id}>
                          <td>
                            {row.image_url ? (
                              <img src={row.image_url} alt={row.name} className="table-thumb" />
                            ) : (
                              <span className="table-thumb-empty">—</span>
                            )}
                          </td>
                          <td className="tabular-nums">{row.sku}</td>
                          <td>
                            <strong>{row.name}</strong>
                            <span className="row-brand">{row.brand}</span>
                          </td>
                          <td>
                            <span className="row-sub-pill">
                              {(row.sub_category ?? 'general').replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td className="tabular-nums">{formatINR(row.price)}</td>
                          <td className="tabular-nums">{row.stock_qty}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 4. REPAIRS & LEDGER */}
        {activeTab === 'repairs' && (
          <div className="ai-panel">
            <h3>Service Centre Tickets &amp; Accounting Ledger</h3>
            <p className="studio-muted tabular-nums">
              All repair mutations, IMEI assignments, and ledger invoices (Non-GST default + optional GST / Udhaar) run through hardened <code>SECURITY DEFINER</code> RPCs (<code>record_ledger_entry</code>) with immutable <code>audit_logs</code>.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
