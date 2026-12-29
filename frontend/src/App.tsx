import { useState } from 'react';
import { StorefrontView } from './components/StorefrontView';
import { OwnerStudioView } from './components/OwnerStudioView';
import { SHOP_INFO } from './lib/catalog';

export function App() {
  const [surface, setSurface] = useState<'storefront' | 'studio'>('storefront');

  return (
    <div className="app-root">
      <header className="editorial-navbar">
        <div className="container editorial-navbar-inner">
          <a href="#top" className="editorial-brand" onClick={() => setSurface('storefront')}>
            <span className="brand-dot" aria-hidden="true" />
            <span className="brand-title">{SHOP_INFO.name}</span>
            <span className="brand-city">Acharapakkam</span>
          </a>

          <nav className="surface-switcher" aria-label="Application surface">
            <button
              type="button"
              className={`surface-btn ${surface === 'storefront' ? 'is-active' : ''}`}
              onClick={() => setSurface('storefront')}
            >
              Storefront
            </button>
            <button
              type="button"
              className={`surface-btn ${surface === 'studio' ? 'is-active' : ''}`}
              onClick={() => setSurface('studio')}
            >
              Owner Studio
            </button>
          </nav>
        </div>
      </header>

      <main>{surface === 'storefront' ? <StorefrontView /> : <OwnerStudioView />}</main>

      <footer className="editorial-footer">
        <div className="container editorial-footer-inner">
          <strong>{SHOP_INFO.name}</strong>
          <span className="tabular-nums">
            {SHOP_INFO.address} · Cell: {SHOP_INFO.phones.join(' / ')}
          </span>
        </div>
      </footer>
    </div>
  );
}
