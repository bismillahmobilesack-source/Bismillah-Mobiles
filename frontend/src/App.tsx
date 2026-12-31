import { useEffect, useState } from 'react';
import { LogOut, UserCheck } from 'lucide-react';
import { StorefrontView } from './components/StorefrontView';
import { CustomerAuthPanel } from './components/CustomerAuthPanel';
import { SHOP_INFO } from './lib/catalog';
import { supabase } from './lib/supabase';

export interface CustomerSessionInfo {
  id: string;
  email: string;
  fullName: string;
  phone: string;
}

export function App() {
  const [authOpen, setAuthOpen] = useState(false);
  const [customer, setCustomer] = useState<CustomerSessionInfo | null>(null);

  async function refreshCustomerSession() {
    if (!supabase) return;
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user;
    if (!user) {
      setCustomer(null);
      return;
    }
    const meta = (user.user_metadata ?? {}) as Record<string, string | undefined>;
    setCustomer({
      id: user.id,
      email: user.email ?? '',
      fullName: meta.full_name ?? meta.name ?? '',
      phone: meta.phone ?? ''
    });
    setAuthOpen(false);
  }

  useEffect(() => {
    refreshCustomerSession();
    if (!supabase) return;
    const { data: sub } = supabase.auth.onAuthStateChange(() => {
      refreshCustomerSession();
    });
    return () => {
      sub.subscription.unsubscribe();
    };
  }, []);

  async function handleSignOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    setCustomer(null);
  }

  return (
    <div className="app-root">
      <header className="editorial-navbar">
        <div className="container editorial-navbar-inner">
          <a href="#top" className="editorial-brand">
            <span className="brand-dot" aria-hidden="true" />
            <span className="brand-title">{SHOP_INFO.name}</span>
            <span className="brand-city">Acharapakkam</span>
          </a>

          <div className="nav-right-group">
            {customer ? (
              <div className="customer-pill-group">
                <span className="hairline-pill">
                  <UserCheck size={15} />
                  <span>{customer.fullName || customer.email}</span>
                </span>
                <button type="button" className="btn-paper-secondary" onClick={handleSignOut}>
                  <LogOut size={14} />
                  <span>Sign Out</span>
                </button>
              </div>
            ) : (
              <button type="button" className="btn-paper-primary" onClick={() => setAuthOpen(true)}>
                Sign In / Sign Up
              </button>
            )}
          </div>
        </div>
      </header>

      <main>
        <StorefrontView
          customer={customer}
          onRequireSignIn={() => setAuthOpen(true)}
        />
      </main>

      <footer className="editorial-footer">
        <div className="container editorial-footer-inner">
          <strong>{SHOP_INFO.name}</strong>
          <span className="tabular-nums">
            {SHOP_INFO.address} · Cell: {SHOP_INFO.phones.join(' / ')}
          </span>
        </div>
      </footer>

      <CustomerAuthPanel
        isOpen={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={refreshCustomerSession}
      />
    </div>
  );
}
