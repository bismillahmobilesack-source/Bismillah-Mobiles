import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Camera,
  ClipboardList,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  Lock,
  LogOut,
  Mail,
  MapPin,
  PackagePlus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { formatINR } from '../lib/cart';
import { CATEGORY_LABELS, STARTER_CATALOG } from '../lib/catalog';
import {
  MAX_LOGIN_ATTEMPTS,
  OWNER_LOCKOUT_KEY,
  clearLoginAttempts,
  getLoginLockoutState,
  recordFailedLoginAttempt
} from '../lib/authValidation';
import {
  isBotHoneypotTriggered,
  isValidEmail,
  isValidPhone,
  isValidSku,
  sanitizeText
} from '../lib/inputValidation';
import { isValidUpiId } from '../lib/upi';
import { UpiPaymentPanel } from './UpiPaymentPanel';
import type { PaymentMethod, Product, ProductCategory, RepairStatus, UserRole } from '../types/database';

const STAFF_ROLES: UserRole[] = ['OWNER', 'MANAGER', 'TECHNICIAN', 'CASHIER'];
const IDLE_TIMEOUT_MS = 15 * 60 * 1000;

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

interface OwnerOrderRow {
  id: string;
  order_number: string;
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  delivery_address: string | null;
  delivery_lat: number | null;
  delivery_lng: number | null;
  status: string;
  payment_method: string;
  payment_status: string;
  total_amount: number;
}

interface OwnerRepairRow {
  id: string;
  ticket_code: string;
  customer_name: string;
  customer_phone: string;
  device_brand: string;
  device_model: string;
  imei: string | null;
  issue_summary: string;
  status: RepairStatus;
  estimated_cost: number | null;
}

interface OwnerLedgerRow {
  id: string;
  entry_date: string;
  entry_type: string;
  invoice_number: string;
  subtotal: number;
  tax_rate: number;
  total_amount: number;
  payment_mode: string;
  udhaar_balance: number;
  notes: string | null;
}

export function OwnerStudioView() {
  // Hardened Staff Auth State
  const [authMode, setAuthMode] = useState<'password' | 'otp_request' | 'otp_verify'>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [otpToken, setOtpToken] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<UserRole | null>(null);
  const [mfaLevel, setMfaLevel] = useState<string>('aal1');
  const [lockout, setLockout] = useState(() => getLoginLockoutState(Date.now(), OWNER_LOCKOUT_KEY));
  const [secondsLeft, setSecondsLeft] = useState(0);

  // Strictly 4 Taskbar Items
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

  // Inventory Rows
  const [products, setProducts] = useState<Product[]>(STARTER_CATALOG);
  const [rowFilterCategory, setRowFilterCategory] = useState<ProductCategory | 'all'>('all');

  // Connected Customer Orders, Repair Tickets & Accounting Ledger
  const [orders, setOrders] = useState<OwnerOrderRow[]>([]);
  const [repairs, setRepairs] = useState<OwnerRepairRow[]>([]);
  const [ledgerRows, setLedgerRows] = useState<OwnerLedgerRow[]>([]);
  const [opsStatus, setOpsStatus] = useState<string | null>(null);

  // New Repair Ticket Form
  const [repCustomerName, setRepCustomerName] = useState('');
  const [repCustomerPhone, setRepCustomerPhone] = useState('');
  const [repBrand, setRepBrand] = useState('');
  const [repModel, setRepModel] = useState('');
  const [repImei, setRepImei] = useState('');
  const [repIssue, setRepIssue] = useState('');
  const [repEstimate, setRepEstimate] = useState('');

  // New Ledger Entry Form
  const [ledType, setLedType] = useState<'sale' | 'repair' | 'expense' | 'credit_udhaar' | 'settlement'>('sale');
  const [ledSubtotal, setLedSubtotal] = useState('');
  const [ledTaxRate, setLedTaxRate] = useState<'0' | '18'>('0');
  const [ledPaymentMode, setLedPaymentMode] = useState<PaymentMethod>('cash');
  const [ledUdhaar, setLedUdhaar] = useState('0');
  const [ledNotes, setLedNotes] = useState('');

  // Shop GPay / UPI Payment Settings
  const [upiIdInput, setUpiIdInput] = useState(
    ((import.meta.env.VITE_SHOP_UPI_ID as string | undefined) || '').trim()
  );
  const [upiMerchantInput, setUpiMerchantInput] = useState('Bismilah Mobiles');

  // Serialized IMEI Stock Entry
  const [imeiProductId, setImeiProductId] = useState('');
  const [imei1, setImei1] = useState('');
  const [imei2, setImei2] = useState('');
  const [serialNum, setSerialNum] = useState('');

  const loadOwnerData = useCallback(async () => {
    if (!supabase) return;
    const [{ data: prodData }, { data: metricsData }, { data: opsData }, { data: settingsData }] =
      await Promise.all([
        supabase
          .from('products')
          .select('id, sku, name, category, sub_category, brand, specs, price, stock_qty, is_serialized, image_url, is_active')
          .order('category', { ascending: true })
          .order('created_at', { ascending: false }),
        supabase.rpc('get_owner_dashboard_metrics'),
        supabase.rpc('get_owner_operations_feed'),
        supabase.from('shop_settings').select('upi_id, upi_merchant_name').eq('id', 'default').maybeSingle()
      ]);

    if (prodData && prodData.length > 0) {
      setProducts(prodData as Product[]);
      if (!imeiProductId) setImeiProductId(prodData[0].id);
    }
    if (metricsData && typeof metricsData === 'object') {
      setMetrics(metricsData as DashboardMetrics);
    }
    if (opsData && typeof opsData === 'object') {
      const feed = opsData as {
        orders?: OwnerOrderRow[];
        repairs?: OwnerRepairRow[];
        ledger?: OwnerLedgerRow[];
      };
      setOrders(feed.orders ?? []);
      setRepairs(feed.repairs ?? []);
      setLedgerRows(feed.ledger ?? []);
    }
    if (settingsData?.upi_id) {
      setUpiIdInput(settingsData.upi_id);
      if (settingsData.upi_merchant_name) setUpiMerchantInput(settingsData.upi_merchant_name);
    }
  }, [imeiProductId]);

  const handleSignOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSessionEmail(null);
    setUserRole(null);
  }, []);

  // Lockout countdown timer
  useEffect(() => {
    if (!lockout.isLocked || !lockout.lockedUntil) {
      setSecondsLeft(0);
      return;
    }
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((lockout.lockedUntil! - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining === 0) {
        setLockout(getLoginLockoutState(Date.now(), OWNER_LOCKOUT_KEY));
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [lockout]);

  // Idle Session Auto-Lock (15 minutes)
  useEffect(() => {
    if (!sessionEmail) return;
    let timer = window.setTimeout(() => {
      setAuthInfo('Session locked after 15 minutes of inactivity.');
      handleSignOut();
    }, IDLE_TIMEOUT_MS);

    const resetTimer = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setAuthInfo('Session locked after 15 minutes of inactivity.');
        handleSignOut();
      }, IDLE_TIMEOUT_MS);
    };

    const events = ['mousemove', 'keydown', 'click', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [sessionEmail, handleSignOut]);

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
        const [{ data: profile }, { data: aalData }] = await Promise.all([
          supabase.from('profiles').select('role').eq('id', user.id).maybeSingle(),
          supabase.auth.mfa.getAuthenticatorAssuranceLevel()
        ]);
        if (!cancelled) {
          const role = (profile?.role as UserRole) ?? 'CUSTOMER';
          setUserRole(role);
          setMfaLevel(aalData?.currentLevel ?? 'aal1');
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
  }, [loadOwnerData]);

  useEffect(() => {
    const options = SUB_CATEGORIES_BY_CATEGORY[category];
    if (options && options.length > 0) {
      setSubCategory(options[0].value);
    }
  }, [category]);

  function handleFileChosen(file: File | undefined) {
    if (!file) return;
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  }

  async function handlePasswordSignIn(e: React.FormEvent) {
    e.preventDefault();
    if (isBotHoneypotTriggered(honeypot)) return;
    if (!isValidEmail(email)) {
      setAuthError('Enter a valid staff email.');
      return;
    }
    const currentLock = getLoginLockoutState(Date.now(), OWNER_LOCKOUT_KEY);
    setLockout(currentLock);
    if (currentLock.isLocked) {
      setAuthError('Staff sign-in temporarily locked. Wait for the cooldown timer.');
      return;
    }
    if (!supabase) {
      setAuthError('Service unavailable.');
      return;
    }

    setAuthError(null);
    setAuthInfo(null);
    const { data, error } = await supabase.auth.signInWithPassword({
      email: sanitizeText(email, 254),
      password
    });

    if (error) {
      const nextLock = recordFailedLoginAttempt(Date.now(), OWNER_LOCKOUT_KEY);
      setLockout(nextLock);
      setAuthError(
        nextLock.isLocked
          ? `Staff sign-in locked for 2 minutes after ${MAX_LOGIN_ATTEMPTS} failed attempts.`
          : `Invalid credentials (${nextLock.remainingAttempts} of ${MAX_LOGIN_ATTEMPTS} attempts remaining).`
      );
      return;
    }

    clearLoginAttempts(OWNER_LOCKOUT_KEY);
    setLockout(getLoginLockoutState(Date.now(), OWNER_LOCKOUT_KEY));

    if (data.user) {
      setSessionEmail(data.user.email ?? null);
      const [{ data: profile }, { data: aalData }] = await Promise.all([
        supabase.from('profiles').select('role').eq('id', data.user.id).maybeSingle(),
        supabase.auth.mfa.getAuthenticatorAssuranceLevel()
      ]);
      const role = (profile?.role as UserRole) ?? 'CUSTOMER';
      setUserRole(role);
      setMfaLevel(aalData?.currentLevel ?? 'aal1');
      if (STAFF_ROLES.includes(role)) {
        loadOwnerData();
      }
    }
  }

  async function handleRequestStaffOtp(e: React.FormEvent) {
    e.preventDefault();
    if (isBotHoneypotTriggered(honeypot)) return;
    const cleanEmail = sanitizeText(email, 254);
    if (!isValidEmail(cleanEmail) || !supabase) {
      setAuthError('Enter a valid staff email.');
      return;
    }

    setAuthError(null);
    setAuthInfo(null);
    const { error } = await supabase.auth.signInWithOtp({
      email: cleanEmail,
      options: { shouldCreateUser: false }
    });
    if (error) {
      setAuthError('Unable to send OTP. Ensure this email belongs to an existing staff account.');
      return;
    }
    setAuthMode('otp_verify');
    setAuthInfo(`Verification OTP sent to ${cleanEmail}.`);
  }

  async function handleVerifyStaffOtp(e: React.FormEvent) {
    e.preventDefault();
    if (isBotHoneypotTriggered(honeypot) || !supabase) return;
    const cleanToken = otpToken.replace(/\D/g, '').trim();
    if (cleanToken.length < 6) {
      setAuthError('Enter the 6-digit OTP code.');
      return;
    }

    setAuthError(null);
    const { data, error } = await supabase.auth.verifyOtp({
      email: sanitizeText(email, 254),
      token: cleanToken,
      type: 'email'
    });
    if (error) {
      setAuthError('Invalid or expired OTP code.');
      return;
    }
    clearLoginAttempts(OWNER_LOCKOUT_KEY);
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

  async function handleUploadProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;

    const cleanName = sanitizeText(name, 120);
    const cleanSku = sanitizeText(sku, 32);
    const cleanBrand = sanitizeText(brand, 60) || 'Generic';
    const numPrice = Number(price);
    const numStock = Number(stockQty);

    if (
      cleanName.length < 2 ||
      !isValidSku(cleanSku) ||
      !Number.isFinite(numPrice) ||
      numPrice < 0 ||
      numPrice > 1000000
    ) {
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
          setUploadStatus('Unable to save product. Verify OWNER/MANAGER role and migrations.');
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

  async function handleOrderStatusChange(orderId: string, nextStatus: string) {
    if (!supabase) return;
    setOpsStatus(null);
    const { error } = await supabase.rpc('update_order_status', {
      p_order_id: orderId,
      p_status: nextStatus
    });
    if (error) {
      setOpsStatus('Unable to update order status.');
      return;
    }
    setOpsStatus('Order status updated and logged.');
    await loadOwnerData();
  }

  async function handleCreateRepair(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;

    const cleanCustomer = sanitizeText(repCustomerName, 100);
    const cleanPhone = sanitizeText(repCustomerPhone, 20);
    const cleanBrand = sanitizeText(repBrand, 60);
    const cleanModel = sanitizeText(repModel, 80);
    const cleanIssue = sanitizeText(repIssue, 240);

    if (cleanCustomer.length < 2 || !isValidPhone(cleanPhone) || cleanBrand.length < 2 || cleanIssue.length < 3) {
      setOpsStatus('Enter customer name, 10-digit mobile number, device brand/model, and issue.');
      return;
    }

    const { error } = await supabase.rpc('upsert_repair_ticket', {
      p_customer_name: cleanCustomer,
      p_customer_phone: cleanPhone,
      p_device_brand: cleanBrand,
      p_device_model: cleanModel,
      p_imei: sanitizeText(repImei, 32) || null,
      p_issue_summary: cleanIssue,
      p_status: 'received',
      p_estimated_cost: repEstimate ? Number(repEstimate) : null
    });

    if (error) {
      setOpsStatus('Unable to save repair ticket.');
      return;
    }

    setRepCustomerName('');
    setRepCustomerPhone('');
    setRepBrand('');
    setRepModel('');
    setRepImei('');
    setRepIssue('');
    setRepEstimate('');
    setOpsStatus('Repair ticket created and synced for customer tracking.');
    await loadOwnerData();
  }

  async function handlePostLedger(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;

    const sub = Number(ledSubtotal);
    const udhaar = Number(ledUdhaar || 0);
    if (!Number.isFinite(sub) || sub < 0 || !Number.isFinite(udhaar) || udhaar < 0) {
      setOpsStatus('Enter valid non-negative ledger amounts.');
      return;
    }

    const { error } = await supabase.rpc('record_ledger_entry', {
      p_entry_type: ledType,
      p_subtotal: sub,
      p_tax_rate: Number(ledTaxRate),
      p_payment_mode: ledPaymentMode,
      p_udhaar_balance: udhaar,
      p_notes: sanitizeText(ledNotes, 200) || null
    });

    if (error) {
      setOpsStatus('Unable to post ledger entry (OWNER/MANAGER/CASHIER required).');
      return;
    }

    setLedSubtotal('');
    setLedUdhaar('0');
    setLedNotes('');
    setOpsStatus('Invoice / ledger entry posted and audited.');
    await loadOwnerData();
  }

  async function handleSaveUpiSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    const cleanUpi = sanitizeText(upiIdInput, 100);
    if (cleanUpi && !isValidUpiId(cleanUpi)) {
      setOpsStatus('Enter a valid UPI ID (example: yourname@okicici or 8838269366@ybl).');
      return;
    }
    const { error } = await supabase.rpc('update_shop_upi_settings', {
      p_upi_id: cleanUpi,
      p_merchant_name: sanitizeText(upiMerchantInput, 80) || 'Bismilah Mobiles'
    });
    if (error) {
      setOpsStatus('Unable to save shop UPI ID (OWNER/MANAGER role required).');
      return;
    }
    setOpsStatus('Shop GPay / UPI QR settings saved and live on Customer Storefront.');
    await loadOwnerData();
  }

  async function handleAddImeiStock(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase || !imeiProductId) return;
    if (!imei1.trim() && !serialNum.trim()) {
      setOpsStatus('Enter IMEI-1 or Serial Number.');
      return;
    }
    const { error } = await supabase.rpc('upsert_inventory_imei', {
      p_product_id: imeiProductId,
      p_imei_1: sanitizeText(imei1, 24) || null,
      p_imei_2: sanitizeText(imei2, 24) || null,
      p_serial_number: sanitizeText(serialNum, 40) || null,
      p_status: 'in_stock'
    });
    if (error) {
      setOpsStatus('Unable to save IMEI row (check duplicate IMEI or staff permissions).');
      return;
    }
    setImei1('');
    setImei2('');
    setSerialNum('');
    setOpsStatus('Serialized IMEI item saved to inventory_items.');
  }

  async function handleRunAiInsights(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setAiLoading(true);
    setAiError(null);
    setAiReport(null);

    try {
      const { data, error } = await supabase.functions.invoke('ai-market-insights', {
        body: { prompt: sanitizeText(aiPrompt, 500) }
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
            <h2>Owner &amp; Staff Studio Login</h2>
          </div>
          <p className="studio-muted">
            Restricted portal protected by Supabase Auth, RLS, rate limits, 15-min idle lock, and RBAC.
          </p>

          <div className="auth-mode-tabs" role="tablist">
            <button
              type="button"
              className={`cat-tab ${authMode === 'password' ? 'is-active' : ''}`}
              onClick={() => {
                setAuthMode('password');
                setAuthError(null);
              }}
            >
              Password Login
            </button>
            <button
              type="button"
              className={`cat-tab ${authMode !== 'password' ? 'is-active' : ''}`}
              onClick={() => {
                setAuthMode('otp_request');
                setAuthError(null);
              }}
            >
              Staff Email OTP
            </button>
          </div>

          <input
            type="text"
            name="website"
            value={honeypot}
            onChange={(e) => setHoneypot(e.target.value)}
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            style={{ position: 'absolute', left: '-9999px', width: '1px', height: '1px', opacity: 0 }}
          />

          {lockout.isLocked && (
            <div className="auth-alert auth-alert--warn" role="alert">
              <ShieldAlert size={16} />
              <span className="tabular-nums">
                Locked after {MAX_LOGIN_ATTEMPTS} failed logins. Retry in {secondsLeft}s.
              </span>
            </div>
          )}

          {authError && <p className="studio-error">{authError}</p>}
          {authInfo && <div className="auth-alert auth-alert--info">{authInfo}</div>}

          {authMode === 'password' && (
            <form onSubmit={handlePasswordSignIn} className="studio-auth-form">
              <label className="auth-field">
                <span>Staff Email</span>
                <div className="input-with-icon">
                  <Mail size={16} />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    autoComplete="email"
                  />
                </div>
              </label>

              <label className="auth-field">
                <span>Password</span>
                <div className="input-with-icon">
                  <Lock size={16} />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    className="pw-eye-btn"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </label>

              <div className="pw-hint-row">
                <KeyRound size={14} />
                <span className="tabular-nums">
                  {lockout.remainingAttempts} of {MAX_LOGIN_ATTEMPTS} login attempts left
                </span>
              </div>

              <button
                type="submit"
                className="btn-paper-primary btn-full"
                disabled={lockout.isLocked}
              >
                Sign In to Owner Studio
              </button>
            </form>
          )}

          {authMode === 'otp_request' && (
            <form onSubmit={handleRequestStaffOtp} className="studio-auth-form">
              <label className="auth-field">
                <span>Registered Staff Email</span>
                <div className="input-with-icon">
                  <Mail size={16} />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
              </label>
              <button type="submit" className="btn-paper-primary btn-full">
                Send Staff Verification OTP
              </button>
            </form>
          )}

          {authMode === 'otp_verify' && (
            <form onSubmit={handleVerifyStaffOtp} className="studio-auth-form">
              <label className="auth-field">
                <span>6-Digit Supabase OTP</span>
                <div className="input-with-icon">
                  <KeyRound size={16} />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={8}
                    value={otpToken}
                    onChange={(e) => setOtpToken(e.target.value)}
                    className="tabular-nums"
                    required
                  />
                </div>
              </label>
              <button type="submit" className="btn-paper-primary btn-full">
                Verify OTP &amp; Open Studio
              </button>
            </form>
          )}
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
          <span className="paper-kicker">OWNER WORKBENCH · CONNECTED TO STOREFRONT API</span>
          <h1 className="editorial-h2">Bismilah Mobiles — Owner Studio</h1>
        </div>
        <div className="studio-user-meta">
          <span className="role-badge">{userRole}</span>
          <span className="db-status-pill">{mfaLevel === 'aal2' ? 'MFA Verified' : '15m Idle Lock'}</span>
          <span className="studio-muted">{sessionEmail}</span>
          <button type="button" className="btn-paper-secondary" onClick={loadOwnerData} title="Refresh data">
            <RefreshCw size={14} />
            <span>Sync</span>
          </button>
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
          <span>Orders, Repairs &amp; Ledger</span>
        </button>
      </div>

      <div className="studio-panel">
        {/* 1. ANALYTICS & MARKET */}
        {activeTab === 'analytics' && (
          <div className="ai-panel">
            <div className="kpi-grid">
              <div className="kpi-card">
                <span>Total Sales</span>
                <strong className="tabular-nums">{formatINR(metrics.total_sales)}</strong>
              </div>
              <div className="kpi-card">
                <span>Customer Orders</span>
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

        {/* 2. UPLOAD PRODUCT */}
        {activeTab === 'upload' && (
          <form onSubmit={handleUploadProduct} className="upload-product-form">
            <h3>Add New Product to Separate Category Row</h3>
            <p className="studio-muted">
              Take a photo or upload an image, choose the exact category row (Tempered/UV Glass, Earbuds, Neckbands, Button Mobiles), and sync directly to the Customer Storefront API.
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

        {/* 3. INVENTORY & ROWS */}
        {activeTab === 'inventory' && (
          <div className="inventory-rows-wrap">
            <div className="inventory-rows-head">
              <div>
                <h3>Category-Separated Product Rows</h3>
                <p className="studio-muted">
                  Synced with the Customer Storefront API. Each item sits in its own category row.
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

            {/* Serialized IMEI / Stock Entry Form */}
            <form onSubmit={handleAddImeiStock} className="ops-form-card">
              <h3>Register Serialized / IMEI Stock Row</h3>
              <div className="upload-fields-grid">
                <label className="auth-field">
                  <span>Select Product *</span>
                  <select value={imeiProductId} onChange={(e) => setImeiProductId(e.target.value)}>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} — {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="auth-field">
                  <span>IMEI 1</span>
                  <input type="text" value={imei1} onChange={(e) => setImei1(e.target.value)} placeholder="15-digit IMEI 1" className="tabular-nums" />
                </label>
                <label className="auth-field">
                  <span>IMEI 2 (Optional)</span>
                  <input type="text" value={imei2} onChange={(e) => setImei2(e.target.value)} placeholder="15-digit IMEI 2" className="tabular-nums" />
                </label>
                <label className="auth-field">
                  <span>Serial Number (Optional)</span>
                  <input type="text" value={serialNum} onChange={(e) => setSerialNum(e.target.value)} placeholder="S/N" className="tabular-nums" />
                </label>
              </div>
              <button type="submit" className="btn-paper-primary">Save IMEI Row</button>
            </form>
          </div>
        )}

        {/* 4. CONNECTED CUSTOMER ORDERS, REPAIRS & ACCOUNTING LEDGER */}
        {activeTab === 'repairs' && (
          <div className="ops-stack">
            {opsStatus && <p className="status-feedback">{opsStatus}</p>}

            {/* Shop GPay / UPI QR Settings */}
            <div className="ops-forms-grid">
              <form onSubmit={handleSaveUpiSettings} className="ops-form-card">
                <h3>GPay / UPI Instant Payment Setup</h3>
                <p className="studio-muted">
                  Add your shop UPI ID so customers get an instant GPay tap-to-pay button &amp; QR code at checkout.
                </p>
                <label className="auth-field">
                  <span>Shop UPI ID (GPay / PhonePe / Paytm)</span>
                  <input
                    type="text"
                    value={upiIdInput}
                    onChange={(e) => setUpiIdInput(e.target.value)}
                    placeholder="e.g. bismilah@okaxis or 8838269366@ybl"
                  />
                </label>
                <label className="auth-field">
                  <span>Display Payee Name</span>
                  <input
                    type="text"
                    value={upiMerchantInput}
                    onChange={(e) => setUpiMerchantInput(e.target.value)}
                    placeholder="Bismilah Mobiles"
                  />
                </label>
                <button type="submit" className="btn-paper-primary">Save Shop GPay / UPI ID</button>
              </form>

              <UpiPaymentPanel
                orderNumber="STORE-QR"
                amount={100}
                upiId={upiIdInput || null}
                merchantName={upiMerchantInput}
              />
            </div>

            {/* Live Customer Orders from Storefront */}
            <section className="ops-section">
              <h3>Live Customer Orders (From Customer Storefront API)</h3>
              {orders.length === 0 ? (
                <p className="studio-muted">No customer orders yet. Orders placed on the customer page appear here automatically.</p>
              ) : (
                <div className="table-scroll">
                  <table className="owner-table">
                    <thead>
                      <tr>
                        <th>Order #</th>
                        <th>Customer &amp; Contact</th>
                        <th>Address / Live GPS</th>
                        <th>Total</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {orders.map((ord) => (
                        <tr key={ord.id}>
                          <td className="tabular-nums"><strong>{ord.order_number}</strong></td>
                          <td>
                            <strong>{ord.customer_name}</strong>
                            <span className="row-brand tabular-nums">{ord.customer_phone} · {ord.customer_email ?? '—'}</span>
                          </td>
                          <td>
                            <span>{ord.delivery_address ?? 'In-store pickup'}</span>
                            {ord.delivery_lat && ord.delivery_lng && (
                              <a
                                href={`https://www.google.com/maps?q=${ord.delivery_lat},${ord.delivery_lng}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="gps-pin-link"
                              >
                                <MapPin size={12} /> View GPS
                              </a>
                            )}
                          </td>
                          <td className="tabular-nums">{formatINR(ord.total_amount)}</td>
                          <td>
                            <select
                              value={ord.status}
                              onChange={(e) => handleOrderStatusChange(ord.id, e.target.value)}
                              aria-label={`Order status for ${ord.order_number}`}
                            >
                              <option value="placed">Placed</option>
                              <option value="confirmed">Confirmed</option>
                              <option value="ready_for_pickup">Ready for Pickup</option>
                              <option value="completed">Completed</option>
                              <option value="cancelled">Cancelled</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Repair Ticket Intake & Ledger Entry Side-by-Side */}
            <div className="ops-forms-grid">
              <form onSubmit={handleCreateRepair} className="ops-form-card">
                <h3>Log Repair Ticket (Service Centre)</h3>
                <input type="text" placeholder="Customer name *" value={repCustomerName} onChange={(e) => setRepCustomerName(e.target.value)} required />
                <input type="tel" placeholder="10-digit mobile *" value={repCustomerPhone} onChange={(e) => setRepCustomerPhone(e.target.value)} required />
                <div className="auth-two-col">
                  <input type="text" placeholder="Brand *" value={repBrand} onChange={(e) => setRepBrand(e.target.value)} required />
                  <input type="text" placeholder="Model *" value={repModel} onChange={(e) => setRepModel(e.target.value)} required />
                </div>
                <input type="text" placeholder="IMEI (optional)" value={repImei} onChange={(e) => setRepImei(e.target.value)} />
                <input type="text" placeholder="Issue summary (e.g. broken display / battery) *" value={repIssue} onChange={(e) => setRepIssue(e.target.value)} required />
                <input type="number" min="0" placeholder="Estimated cost INR (optional)" value={repEstimate} onChange={(e) => setRepEstimate(e.target.value)} />
                <button type="submit" className="btn-paper-primary">Create Repair Ticket</button>
              </form>

              <form onSubmit={handlePostLedger} className="ops-form-card">
                <h3>Record Accounting Ledger Entry</h3>
                <select value={ledType} onChange={(e) => setLedType(e.target.value as typeof ledType)}>
                  <option value="sale">Sale</option>
                  <option value="repair">Repair Income</option>
                  <option value="credit_udhaar">Credit / Udhaar</option>
                  <option value="settlement">Udhaar Settlement</option>
                  <option value="expense">Expense</option>
                </select>
                <div className="auth-two-col">
                  <input type="number" min="0" placeholder="Subtotal INR *" value={ledSubtotal} onChange={(e) => setLedSubtotal(e.target.value)} required />
                  <select value={ledTaxRate} onChange={(e) => setLedTaxRate(e.target.value as '0' | '18')}>
                    <option value="0">Non-GST (0%)</option>
                    <option value="18">GST 18% (9% + 9%)</option>
                  </select>
                </div>
                <div className="auth-two-col">
                  <select value={ledPaymentMode} onChange={(e) => setLedPaymentMode(e.target.value as PaymentMethod)}>
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="pay_in_store">Pay in Store</option>
                  </select>
                  <input type="number" min="0" placeholder="Udhaar balance" value={ledUdhaar} onChange={(e) => setLedUdhaar(e.target.value)} />
                </div>
                <input type="text" placeholder="Invoice notes (optional)" value={ledNotes} onChange={(e) => setLedNotes(e.target.value)} />
                <button type="submit" className="btn-paper-primary">Post Ledger Invoice</button>
              </form>
            </div>

            {repairs.length > 0 && (
              <section className="ops-section">
                <h3>Recent Repair Tickets ({repairs.length})</h3>
                <div className="table-scroll">
                  <table className="owner-table">
                    <thead>
                      <tr>
                        <th>Ticket #</th>
                        <th>Customer</th>
                        <th>Device</th>
                        <th>Issue</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {repairs.map((r) => (
                        <tr key={r.id}>
                          <td className="tabular-nums"><strong>{r.ticket_code}</strong></td>
                          <td>{r.customer_name} ({r.customer_phone})</td>
                          <td>{r.device_brand} {r.device_model}</td>
                          <td>{r.issue_summary}</td>
                          <td><span className="row-sub-pill">{r.status.replace(/_/g, ' ')}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {ledgerRows.length > 0 && (
              <section className="ops-section">
                <h3>Recent Accounting Ledger ({ledgerRows.length})</h3>
                <div className="table-scroll">
                  <table className="owner-table">
                    <thead>
                      <tr>
                        <th>Invoice #</th>
                        <th>Date</th>
                        <th>Type</th>
                        <th>Total</th>
                        <th>Udhaar</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ledgerRows.map((l) => (
                        <tr key={l.id}>
                          <td className="tabular-nums"><strong>{l.invoice_number}</strong></td>
                          <td className="tabular-nums">{l.entry_date}</td>
                          <td>{l.entry_type}</td>
                          <td className="tabular-nums">{formatINR(l.total_amount)}</td>
                          <td className="tabular-nums">{formatINR(l.udhaar_balance)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
