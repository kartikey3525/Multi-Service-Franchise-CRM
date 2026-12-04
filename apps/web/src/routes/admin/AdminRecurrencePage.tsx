import { useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api';
import en from '../../messages/en.json';
import hi from '../../messages/hi.json';

type Item = {
  serviceId: string;
  key: string;
  name: string;
  serviceActive: boolean;
  recurring: boolean;
  cadence: { unit: 'days' | 'weeks' | 'months' | 'years'; interval: number } | null;
  handoffMode: 'reminder' | 'draft_order';
  leadTimeDays: number;
  approved: boolean;
  approvedAt: string | null;
};
const dictionaries = { en: en.crmRecurrence, hi: hi.crmRecurrence };

export function AdminRecurrencePage() {
  const [language, setLanguage] = useState<'en' | 'hi'>('en');
  const [items, setItems] = useState<Item[]>([]);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const copy = dictionaries[language];
  const current = items.find((item) => item.serviceId === selected);

  async function load() {
    const result = await apiRequest<{ items: Item[] }>('/admin/crm/recurrence');
    setItems(result.items);
    setSelected((value) => value || result.items[0]?.serviceId || '');
  }
  useEffect(() => {
    void load().catch(() => setError(copy.loadFailed));
  }, []);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!current) return;
    const form = new FormData(event.currentTarget);
    const recurring = form.get('recurring') === 'on';
    const approved = form.get('approved') === 'on';
    if (approved && !window.confirm(copy.confirmApproval)) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/admin/crm/recurrence/${current.serviceId}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          recurring,
          cadence: { unit: String(form.get('unit')), interval: Number(form.get('interval')) },
          handoffMode: String(form.get('handoffMode')),
          leadTimeDays: Number(form.get('leadTimeDays')),
          approved,
          previewFrom: '2026-01-15T18:30:00.000Z',
        }),
      });
      await load();
      setNotice(copy.saved);
    } catch {
      setError(copy.saveFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="crm-recurrence page-shell" aria-labelledby="recurrence-title">
      <header className="crm-recurrence__header">
        <div>
          <p className="eyebrow">{copy.eyebrow}</p>
          <h1 id="recurrence-title">{copy.title}</h1>
          <p>{copy.intro}</p>
        </div>
        <button
          className="button button--quiet"
          type="button"
          onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
          aria-label={copy.language}
        >
          {language === 'en' ? 'हिन्दी' : 'English'}
        </button>
      </header>
      <section className="crm-recurrence__notice" aria-live="polite">
        <strong>{copy.gatedTitle}</strong>
        <p>{copy.gatedText}</p>
      </section>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="form-success">
          {notice}
        </p>
      )}
      {items.length === 0 ? (
        <section className="empty-state">
          <h2>{copy.emptyTitle}</h2>
          <p>{copy.emptyText}</p>
          <a className="button button--quiet" href="/admin/catalogue">
            {copy.catalogueLink}
          </a>
        </section>
      ) : (
        <div className="crm-recurrence__layout">
          <nav className="crm-recurrence__services" aria-label={copy.services}>
            {items.map((item) => (
              <button
                type="button"
                key={item.serviceId}
                className={
                  item.serviceId === selected
                    ? 'crm-recurrence__service is-active'
                    : 'crm-recurrence__service'
                }
                onClick={() => setSelected(item.serviceId)}
              >
                <strong>{item.name || item.key}</strong>
                <span>{item.approved && item.recurring ? copy.approved : copy.notApproved}</span>
              </button>
            ))}
          </nav>
          {current && (
            <form className="crm-recurrence__form panel" onSubmit={save}>
              <div className="crm-recurrence__form-head">
                <div>
                  <span className="status-chip">
                    {current.approved && current.recurring ? copy.approved : copy.gated}
                  </span>
                  <h2>{current.name || current.key}</h2>
                  <p>{current.serviceActive ? copy.serviceReady : copy.serviceUnreviewed}</p>
                </div>
              </div>
              <label className="check-field">
                <input type="checkbox" name="recurring" defaultChecked={current.recurring} />
                <span>
                  <strong>{copy.recurringLabel}</strong>
                  <small>{copy.recurringHelp}</small>
                </span>
              </label>
              <fieldset>
                <legend>{copy.cadence}</legend>
                <div className="crm-recurrence__fields">
                  <label>
                    {copy.interval}
                    <input
                      name="interval"
                      type="number"
                      min="1"
                      max="120"
                      defaultValue={current.cadence?.interval ?? 1}
                      required
                    />
                  </label>
                  <label>
                    {copy.unit}
                    <select name="unit" defaultValue={current.cadence?.unit ?? 'months'}>
                      <option value="days">{copy.days}</option>
                      <option value="weeks">{copy.weeks}</option>
                      <option value="months">{copy.months}</option>
                      <option value="years">{copy.years}</option>
                    </select>
                  </label>
                  <label>
                    {copy.handoff}
                    <select name="handoffMode" defaultValue={current.handoffMode}>
                      <option value="reminder">{copy.reminder}</option>
                      <option value="draft_order">{copy.draftOrder}</option>
                    </select>
                  </label>
                  <label>
                    {copy.leadTime}
                    <input
                      name="leadTimeDays"
                      type="number"
                      min="0"
                      max="365"
                      defaultValue={current.leadTimeDays}
                      required
                    />
                  </label>
                </div>
              </fieldset>
              <label className="check-field check-field--approval">
                <input type="checkbox" name="approved" defaultChecked={current.approved} />
                <span>
                  <strong>{copy.approveLabel}</strong>
                  <small>{copy.approveHelp}</small>
                </span>
              </label>
              {current.approvedAt && (
                <p className="muted-copy">
                  {copy.approvedAt}:{' '}
                  {new Date(current.approvedAt).toLocaleString(
                    language === 'hi' ? 'hi-IN' : 'en-IN',
                    { timeZone: 'Asia/Kolkata' },
                  )}
                </p>
              )}
              <div className="crm-recurrence__footer">
                <p>{copy.noServiceValues}</p>
                <button className="button" disabled={busy}>
                  {busy ? copy.saving : copy.save}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </main>
  );
}
