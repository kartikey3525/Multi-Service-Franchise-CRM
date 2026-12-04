import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { apiRequest } from '../../lib/api';
import en from '../../messages/en.json';
import hi from '../../messages/hi.json';

export function NotificationBell({ area }: { area: 'admin' | 'partner' }) {
  const location = useLocation();
  const [unread, setUnread] = useState<number>();
  const [hindi, setHindi] = useState(() => localStorage.getItem('crm_language') === 'hi');
  useEffect(() => {
    let active = true;
    let sequence = 0;
    function refresh() {
      setHindi(localStorage.getItem('crm_language') === 'hi');
      const request = ++sequence;
      void apiRequest<{ unread: number }>('/notification-centre/unread').then(
        (result) => {
          if (active && request === sequence) setUnread(result.unread);
        },
        () => {
          if (active && request === sequence) setUnread(undefined);
        },
      );
    }
    refresh();
    const interval = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    window.addEventListener('crm-notifications-changed', refresh);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('crm-notifications-changed', refresh);
    };
  }, [location.pathname]);
  const copy = (hindi ? hi : en).notificationCentre;
  return (
    <Link
      className="notification-bell"
      to={`/${area}/notifications`}
      aria-label={
        unread ? `${copy.title} · ${copy.unread.replace('{count}', String(unread))}` : copy.title
      }
    >
      <span aria-hidden="true">🔔︎</span>
      {unread ? (
        <span className="notification-bell__count" aria-hidden="true">
          {unread > 99 ? '99+' : unread}
        </span>
      ) : null}
    </Link>
  );
}
