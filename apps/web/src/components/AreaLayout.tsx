import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import messages from '../messages/en.json';

type AreaLayoutProps = Readonly<{ area: 'public' | 'partner' | 'admin'; children: ReactNode }>;

export function AreaLayout({ area, children }: AreaLayoutProps) {
  const home = area === 'public' ? '/' : `/${area}`;
  return (
    <div className={`app-shell app-shell--${area}`}>
      <header className="site-header">
        <Link className="brand" to="/">
          {messages.brand}
        </Link>
        <nav aria-label={messages.navigation}>
          <Link to="/plans">{messages.plans}</Link>
          <Link to="/services">{messages.services}</Link>
          <Link to="/partner/login">{messages.partnerPortal}</Link>
          <Link to="/admin/login">{messages.adminPortal}</Link>
        </nav>
      </header>
      <main className="page-content" data-area={area} data-home={home}>
        {children}
      </main>
      <footer>{messages.tagline}</footer>
    </div>
  );
}
