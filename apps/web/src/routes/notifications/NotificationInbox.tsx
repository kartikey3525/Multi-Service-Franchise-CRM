import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, EmptyState, Toast } from '../../components/ui';
import { apiRequest } from '../../lib/api';
import english from '../../messages/en.json';
import hindi from '../../messages/hi.json';

type Item = {
  id: string;
  source: 'orders' | 'support' | 'reminders';
  orderNumber?: string;
  eventType?: string;
  title?: string;
  message?: string;
  readAt: string | null;
  createdAt: string;
  href: string;
};
const types = ['orders', 'support', 'kyc', 'payouts'] as const;
type EmailType = (typeof types)[number];
type Inbox = { items: Item[]; unread: number };
const endpoint = '/notification-centre';

export function NotificationInbox() {
  const [language, setLanguage] = useState<'en' | 'hi'>(() =>
    localStorage.getItem('crm_language') === 'hi' ? 'hi' : 'en',
  );
  const [inbox, setInbox] = useState<Inbox>();
  const [preferences, setPreferences] = useState<Record<EmailType, boolean>>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const locale = language === 'hi' ? hindi : english;
  const copy = locale.notificationCentre;
  const t = locale.notifications;
  useEffect(() => {
    let active = true;
    void Promise.all([
      apiRequest<Inbox>(endpoint),
      apiRequest<Record<EmailType, boolean>>(endpoint + '/preferences'),
    ])
      .then(([data, prefs]) => {
        if (active) {
          setInbox(data);
          setPreferences(prefs);
        }
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, []);
  function headers() {
    return {
      'content-type': 'application/json',
      'x-csrf-token': sessionStorage.getItem('crm_csrf_token') ?? '',
    };
  }
  async function markRead(items: Item[]) {
    setBusy(true);
    setError(false);
    try {
      await apiRequest(endpoint + '/read', {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ items: items.map(({ id, source }) => ({ id, source })) }),
      });
      setInbox(await apiRequest<Inbox>(endpoint));
      window.dispatchEvent(new Event('crm-notifications-changed'));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  async function save(type: EmailType, enabled: boolean) {
    setBusy(true);
    setError(false);
    setSaved(false);
    try {
      await apiRequest(endpoint + '/preferences/' + type, {
        method: 'PUT',
        headers: headers(),
        body: JSON.stringify({ enabled }),
      });
      setPreferences((current) => current && { ...current, [type]: enabled });
      setSaved(true);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  const unreadItems = inbox?.items.filter((item) => !item.readAt) ?? [];
  return (
    <main className="admin-content notification-inbox">
      <header className="notification-inbox__header">
        <div>
          <h1>{copy.title}</h1>
          {inbox && (
            <p aria-live="polite">{copy.unread.replace('{count}', String(inbox.unread))}</p>
          )}
        </div>
        <label className="notification-inbox__language">
          {t.language}
          <select
            value={language}
            onChange={(event) => {
              const value = event.target.value === 'hi' ? 'hi' : 'en';
              localStorage.setItem('crm_language', value);
              setLanguage(value);
              window.dispatchEvent(new Event('crm-notifications-changed'));
            }}
          >
            <option value="en">English</option>
            <option value="hi">हिन्दी</option>
          </select>
        </label>
      </header>
      {error && <Toast tone="error">{t.error}</Toast>}
      {!inbox && !error && <p role="status">{t.loading}</p>}
      {unreadItems.length > 0 && (
        <Button tone="quiet" disabled={busy} onClick={() => void markRead(unreadItems)}>
          {copy.markVisible}
        </Button>
      )}
      {inbox?.items.length === 0 && <EmptyState title={t.empty} description={copy.emptyHelp} />}
      <ol className="notification-inbox__list">
        {inbox?.items.map((item) => {
          const title =
            item.source === 'support'
              ? copy.supportTitle
              : item.source === 'reminders'
                ? copy.reminderTitle
                : (t.titles[item.eventType as keyof typeof t.titles] ?? item.title);
          const description =
            item.source === 'support'
              ? copy.supportBody
              : item.source === 'reminders'
                ? copy.reminderBody
                : language === 'en'
                  ? item.message
                  : item.orderNumber;
          const action =
            item.source === 'support'
              ? copy.openSupport
              : item.source === 'reminders'
                ? copy.openReminders
                : t.viewOrder;
          return (
            <li
              key={item.source + ':' + item.id}
              className={`notification-card ${item.readAt ? '' : 'notification-card--unread'}`}
            >
              <div className="notification-card__copy">
                <div className="notification-card__title">
                  <h2>{title}</h2>
                  {!item.readAt && <span className="status-badge">{t.unread}</span>}
                </div>
                <p>{description}</p>
                <time dateTime={item.createdAt}>
                  {new Date(item.createdAt).toLocaleString(language === 'hi' ? 'hi-IN' : 'en-IN', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                    timeZone: 'Asia/Kolkata',
                  })}
                </time>
              </div>
              <div className="notification-card__actions">
                <Link className="button button--secondary" to={item.href}>
                  {action}
                </Link>
                {!item.readAt && (
                  <Button tone="quiet" disabled={busy} onClick={() => void markRead([item])}>
                    {copy.markIndividual}
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {preferences && (
        <Card className="notification-preferences">
          <h2>{copy.preferences}</h2>
          <p>{copy.help}</p>
          {types.map((type) => (
            <label key={type}>
              <input
                type="checkbox"
                checked={preferences[type]}
                disabled={busy}
                onChange={(event) => void save(type, event.target.checked)}
              />
              <span>{copy[type]}</span>
            </label>
          ))}
          {saved && <p role="status">{copy.saved}</p>}
        </Card>
      )}
    </main>
  );
}
