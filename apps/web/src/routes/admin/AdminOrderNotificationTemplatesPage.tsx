import { useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api';
import english from '../../messages/en.json';
import hindi from '../../messages/hi.json';

type Template = {
  key: string;
  subject: string;
  body: string;
  inAppTitle: string;
  inAppBody: string;
  enabled: boolean;
};

export function AdminOrderNotificationTemplatesPage() {
  const [language, setLanguage] = useState<'en' | 'hi'>(() =>
    localStorage.getItem('crm_language') === 'hi' ? 'hi' : 'en',
  );
  const [items, setItems] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const t = (language === 'hi' ? hindi : english).notifications;
  useEffect(() => {
    let active = true;
    void apiRequest<{ items: Template[] }>('/admin/order-notification-templates')
      .then(({ items }) => {
        if (active) setItems(items);
      })
      .catch(() => {
        if (active) setError(t.templatesError);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);
  function change(key: string, field: keyof Template, value: string | boolean) {
    setItems((current) =>
      current.map((item) => (item.key === key ? { ...item, [field]: value } : item)),
    );
    setSaved(false);
  }
  async function save(item: Template) {
    setError('');
    setSaved(false);
    try {
      await apiRequest(`/admin/order-notification-templates/${item.key}`, {
        method: 'PUT',
        body: JSON.stringify({
          subject: item.subject,
          body: item.body,
          inAppTitle: item.inAppTitle,
          inAppBody: item.inAppBody,
          enabled: item.enabled,
        }),
      });
      setSaved(true);
    } catch {
      setError(t.saveError);
    }
  }
  return (
    <main className="admin-content notification-templates">
      <header className="notification-inbox__header">
        <div>
          <p className="eyebrow">Northstar Franchise Desk</p>
          <h1>{t.templatesTitle}</h1>
          <p>{t.templatesIntro}</p>
        </div>
        <label className="notification-inbox__language">
          {t.language}
          <select
            value={language}
            onChange={(event) => {
              const value = event.target.value as 'en' | 'hi';
              setLanguage(value);
              localStorage.setItem('crm_language', value);
            }}
          >
            <option value="en">English</option>
            <option value="hi">हिन्दी</option>
          </select>
        </label>
      </header>
      {loading && <p role="status">{t.loadingTemplates}</p>}
      {error && <p role="alert">{error}</p>}
      {saved && <p role="status">{t.saved}</p>}
      <div className="notification-templates__list">
        {items.map((item) => (
          <section className="notification-template-card" key={item.key}>
            <div>
              <h2>{t.titles[item.key as keyof typeof t.titles] ?? item.key}</h2>
              <p>
                {t.templateKey} <code>{item.key}</code>
              </p>
            </div>
            <label>
              {t.emailSubject}
              <input
                maxLength={180}
                value={item.subject}
                onChange={(event) => change(item.key, 'subject', event.target.value)}
              />
            </label>
            <label>
              {t.emailMessage}
              <textarea
                maxLength={4000}
                rows={3}
                value={item.body}
                onChange={(event) => change(item.key, 'body', event.target.value)}
              />
            </label>
            <label>
              {t.inAppTitle}
              <input
                maxLength={160}
                value={item.inAppTitle}
                onChange={(event) => change(item.key, 'inAppTitle', event.target.value)}
              />
            </label>
            <label>
              {t.inAppMessage}
              <textarea
                maxLength={500}
                rows={2}
                value={item.inAppBody}
                onChange={(event) => change(item.key, 'inAppBody', event.target.value)}
              />
            </label>
            <div className="notification-template-card__actions">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={item.enabled}
                  onChange={(event) => change(item.key, 'enabled', event.target.checked)}
                />
                {t.enableEmail}
              </label>
              <button className="button" onClick={() => void save(item)}>
                {t.saveTemplate}
              </button>
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
