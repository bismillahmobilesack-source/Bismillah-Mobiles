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
          <a href="/owner.html" className="editorial-brand">
            <span className="brand-dot" aria-hidden="true" />
            <span className="brand-title">{SHOP_INFO.name}</span>
            <span className="brand-city">Owner Studio</span>
          </a>

          <a href="/" className="btn-paper-secondary">
            Customer Storefront ↗
          </a>
        </div>
      </header>

      <main>
        <OwnerStudioView />
      </main>

      <footer className="editorial-footer">
        <div className="container editorial-footer-inner">
          <strong>{SHOP_INFO.name} · Staff &amp; Accounting Workbench</strong>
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
