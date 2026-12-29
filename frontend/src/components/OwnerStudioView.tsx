import { useEffect, useState } from 'react';
import { Lock, LogOut, PackagePlus, ClipboardList, ReceiptIndianRupee, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { UserRole } from '../types/database';

const STAFF_ROLES: UserRole[] = ['OWNER', 'MANAGER', 'TECHNICIAN', 'CASHIER'];

export function OwnerStudioView() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<UserRole | null>(null);
  const [activeTab, setActiveTab] = useState<'catalog' | 'imei' | 'repairs' | 'ledger'>('catalog');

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
          setUserRole((profile?.role as UserRole) ?? 'CUSTOMER');
        }
      }
      if (!cancelled) setLoading(false);
    }
    checkSession();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) {
      setAuthError('Supabase client is not configured. Check your .env file.');
      return;
    }
    setAuthError(null);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setAuthError(error.message);
      return;
    }
    if (data.user) {
      setSessionEmail(data.user.email ?? null);
      const { data: profile } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', data.user.id)
        .maybeSingle();
      setUserRole((profile?.role as UserRole) ?? 'CUSTOMER');
    }
  }

  async function handleSignOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSessionEmail(null);
    setUserRole(null);
  }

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
            Protected by Supabase Auth, RLS, and staff RBAC (OWNER, MANAGER, TECHNICIAN, CASHIER).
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
            <button type="submit" className="btn-paper-primary btn-full">
              Sign In to Studio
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
          <span className="paper-kicker">OWNER &amp; STAFF WORKBENCH</span>
          <h1 className="editorial-h2">Bismilah Mobiles Studio</h1>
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

      <div className="studio-tabs" role="tablist">
        <button
          type="button"
          className={`cat-tab ${activeTab === 'catalog' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('catalog')}
        >
          <PackagePlus size={15} />
          <span>Product Upload</span>
        </button>
        <button
          type="button"
          className={`cat-tab ${activeTab === 'imei' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('imei')}
        >
          <ShieldCheck size={15} />
          <span>IMEI Stock</span>
        </button>
        <button
          type="button"
          className={`cat-tab ${activeTab === 'repairs' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('repairs')}
        >
          <ClipboardList size={15} />
          <span>CRM &amp; Repairs</span>
        </button>
        <button
          type="button"
          className={`cat-tab ${activeTab === 'ledger' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('ledger')}
        >
          <ReceiptIndianRupee size={15} />
          <span>Accounting Ledger</span>
        </button>
      </div>

      <div className="studio-panel">
        {activeTab === 'catalog' && (
          <div>
            <h3>Product Upload &amp; Image Validation</h3>
            <p className="studio-muted">
              Connected to <code>products</code> table and scoped <code>product-images</code> bucket (5 MB max, JPEG/PNG/WebP).
            </p>
          </div>
        )}
        {activeTab === 'imei' && (
          <div>
            <h3>IMEI &amp; Serialized Stock</h3>
            <p className="studio-muted tabular-nums">
              Tracks <code>inventory_items</code> (IMEI-1, IMEI-2, Serial Number, Status: in_stock / reserved / sold / returned).
            </p>
          </div>
        )}
        {activeTab === 'repairs' && (
          <div>
            <h3>Customer CRM &amp; Repair Tickets</h3>
            <p className="studio-muted">
              Manages <code>profiles</code>, purchase/service history, and <code>repair_tickets</code> workflow stages.
            </p>
          </div>
        )}
        {activeTab === 'ledger' && (
          <div>
            <h3>Accounting Ledger (Non-GST Default + Optional GST)</h3>
            <p className="studio-muted tabular-nums">
              Tracks <code>ledger_entries</code>, payment modes (Pay in Store / UPI / Cash), credit/udhaar balances, and immutable <code>audit_logs</code>.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
