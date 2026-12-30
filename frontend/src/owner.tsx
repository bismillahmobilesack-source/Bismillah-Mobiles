import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { OwnerStudioView } from './components/OwnerStudioView';
import { SHOP_INFO } from './lib/catalog';
import './styles/editorial.css';

function OwnerApp() {
  return (
    <div className="app-root">
      <header className="editorial-navbar">
        <div className="container editorial-navbar-inner">
          <div className="editorial-brand">
            <span className="brand-dot" aria-hidden="true" />
            <span className="brand-title">{SHOP_INFO.name}</span>
            <span className="brand-city">Owner Portal · Restricted</span>
          </div>

          <span className="db-status-pill">Staff RBAC + RLS Protected</span>
        </div>
      </header>

      <main>
        <OwnerStudioView />
      </main>

      <footer className="editorial-footer">
        <div className="container editorial-footer-inner">
          <strong>{SHOP_INFO.name} · Private Owner &amp; Accounting Studio</strong>
          <span className="tabular-nums">{SHOP_INFO.address}</span>
        </div>
      </footer>
    </div>
  );
}

createRoot(document.getElementById('owner-root')!).render(
  <StrictMode>
    <OwnerApp />
  </StrictMode>
);
