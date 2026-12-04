import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../../lib/api';
import en from '../../messages/en.json';
import hi from '../../messages/hi.json';

type Stage = 'new' | 'contacted' | 'qualified' | 'won' | 'lost';
type Lead = {
  id: string;
  name: string;
  mobile: string;
  email: string | null;
  source: string;
  stage: Stage;
  ownerUserId: string | null;
  nextFollowupAt: string | null;
  notes: string | null;
  customerId: string | null;
};
type Staff = { id: string; name: string };
type Activity = { id: string; type: string; note: string; at: string };
const stages: Stage[] = ['new', 'contacted', 'qualified', 'won', 'lost'];
const copy = { en: en.partnerLeads, hi: hi.partnerLeads };

export function PartnerLeadsPage({ permissions }: { permissions: string[] }) {
  const canManage = permissions.includes('leads.manage');
  const [locale, setLocale] = useState<'en' | 'hi'>('en');
  const t = copy[locale];
  const [leads, setLeads] = useState<Lead[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [selected, setSelected] = useState<Lead | null>(null);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [stageFilter, setStageFilter] = useState('');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  async function refresh() {
    const queryString = new URLSearchParams();
    if (stageFilter) queryString.set('stage', stageFilter);
    if (query.trim()) queryString.set('q', query.trim());
    const [result, staffResult] = await Promise.all([
      apiRequest<{ items: Lead[] }>(`/leads${queryString.size ? `?${queryString}` : ''}`),
      apiRequest<{ items: Staff[] }>('/leads/staff'),
    ]);
    setLeads(result.items);
    setStaff(staffResult.items);
  }
  useEffect(() => {
    document.title = `${copy[locale].title} — Northstar Franchise Desk`;
  }, [locale]);
  useEffect(() => {
    let active = true;
    void refresh().catch(() => {
      if (active) setError(t.loadFailed);
    });
    return () => {
      active = false;
    };
  }, [stageFilter, query]);
  async function createLead(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setStatus('');
    const form = new FormData(event.currentTarget);
    try {
      await apiRequest('/leads', {
        method: 'POST',
        body: JSON.stringify({
          name: form.get('name'),
          mobile: form.get('mobile'),
          email: form.get('email') || undefined,
          ownerUserId: form.get('ownerUserId') || undefined,
          nextFollowupAt: form.get('nextFollowupAt')
            ? new Date(`${form.get('nextFollowupAt')}T12:00:00`).toISOString()
            : undefined,
          notes: form.get('notes') || undefined,
        }),
      });
      event.currentTarget.reset();
      setStatus(t.saved);
      await refresh();
    } catch {
      setError(t.saveFailed);
    } finally {
      setBusy(false);
    }
  }
  async function changeStage(lead: Lead, stage: Stage) {
    try {
      await apiRequest(`/leads/${lead.id}`, { method: 'PATCH', body: JSON.stringify({ stage }) });
      await refresh();
    } catch {
      setError(t.saveFailed);
    }
  }
  async function convertLead(lead: Lead) {
    try {
      await apiRequest(`/leads/${lead.id}/convert`, { method: 'POST', body: JSON.stringify({}) });
      setStatus(t.converted);
      await refresh();
    } catch {
      setError(t.convertFailed);
    }
  }
  async function openActivity(lead: Lead) {
    setSelected(lead);
    try {
      setActivities(
        (await apiRequest<{ items: Activity[] }>(`/leads/${lead.id}/activities`)).items,
      );
    } catch {
      setError(t.loadFailed);
    }
  }
  async function addActivity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const form = new FormData(event.currentTarget);
    try {
      await apiRequest(`/leads/${selected.id}/activities`, {
        method: 'POST',
        body: JSON.stringify({ type: form.get('type'), note: form.get('note') }),
      });
      event.currentTarget.reset();
      await openActivity(selected);
    } catch {
      setError(t.saveFailed);
    }
  }
  const ownerName = (id: string | null) =>
    staff.find((user) => user.id === id)?.name ?? t.unassigned;
  return (
    <main className="admin-content partner-leads-page">
      <header className="crm-page-heading">
        <div>
          <p className="eyebrow">{t.eyebrow}</p>
          <h1>{t.title}</h1>
          <p>{t.subtitle}</p>
        </div>
        <button
          className="ui-button ui-button--quiet"
          type="button"
          onClick={() => setLocale(locale === 'en' ? 'hi' : 'en')}
          aria-label={t.changeLanguage}
        >
          {locale === 'en' ? 'हिन्दी' : 'English'}
        </button>
      </header>
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {status && (
        <p role="status" className="form-success">
          {status}
        </p>
      )}
      {canManage && (
        <form className="lead-create-card" onSubmit={createLead}>
          <h2>{t.newLead}</h2>
          <div className="lead-form-grid">
            <label>
              {t.name}
              <input className="ui-input" name="name" required maxLength={160} />
            </label>
            <label>
              {t.mobile}
              <input className="ui-input" name="mobile" required inputMode="tel" />
            </label>
            <label>
              {t.email}
              <input className="ui-input" name="email" type="email" />
            </label>
            <label>
              {t.owner}
              <select className="ui-select" name="ownerUserId">
                <option value="">{t.unassigned}</option>
                {staff.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t.followup}
              <input className="ui-input" name="nextFollowupAt" type="date" />
            </label>
            <label className="lead-notes-field">
              {t.notes}
              <textarea className="ui-input" name="notes" rows={2} maxLength={4000} />
            </label>
          </div>
          <button className="ui-button ui-button--primary" disabled={busy}>
            {busy ? t.loading : t.create}
          </button>
        </form>
      )}
      <section aria-label={t.title} className="lead-pipeline">
        <div className="lead-filter-bar">
          <label>
            {t.search}
            <input
              className="ui-input"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <label>
            {t.allStages}
            <select
              className="ui-select"
              value={stageFilter}
              onChange={(event) => setStageFilter(event.target.value)}
            >
              <option value="">{t.allStages}</option>
              {stages.map((stage) => (
                <option key={stage} value={stage}>
                  {t.stages[stage]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="lead-board">
          {stages.map((stage) => {
            const items = leads.filter((lead) => lead.stage === stage);
            return (
              <section
                className="lead-lane"
                key={stage}
                aria-label={`${t.stages[stage]} (${items.length})`}
              >
                <header>
                  <h2>{t.stages[stage]}</h2>
                  <span>{items.length}</span>
                </header>
                {items.length === 0 ? (
                  <p className="lead-lane-empty">—</p>
                ) : (
                  items.map((lead) => (
                    <article className="lead-card" key={lead.id}>
                      <button
                        className="lead-card-open"
                        type="button"
                        onClick={() => void openActivity(lead)}
                      >
                        <strong>{lead.name}</strong>
                        <span>{lead.mobile}</span>
                        <small>{ownerName(lead.ownerUserId)}</small>
                      </button>
                      {canManage && (
                        <label className="lead-stage-control">
                          {t.allStages}
                          <select
                            className="ui-select"
                            aria-label={`${t.allStages}: ${lead.name}`}
                            value={lead.stage}
                            onChange={(event) =>
                              void changeStage(lead, event.target.value as Stage)
                            }
                          >
                            {stages.map((option) => (
                              <option key={option} value={option}>
                                {t.stages[option]}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {canManage && !lead.customerId && (
                        <button
                          className="ui-button ui-button--quiet"
                          type="button"
                          onClick={() => void convertLead(lead)}
                        >
                          {t.convertToCustomer}
                        </button>
                      )}
                      {lead.nextFollowupAt && (
                        <time dateTime={lead.nextFollowupAt}>
                          {new Date(lead.nextFollowupAt).toLocaleDateString(
                            locale === 'hi' ? 'hi-IN' : 'en-IN',
                          )}
                        </time>
                      )}
                    </article>
                  ))
                )}
              </section>
            );
          })}
        </div>
        {!leads.length && <p className="empty-state">{t.empty}</p>}
      </section>
      {selected && (
        <section className="lead-activity-panel" aria-label={t.activity}>
          <header>
            <h2>
              {t.activity}: {selected.name}
            </h2>
            <button
              className="ui-button ui-button--quiet"
              onClick={() => setSelected(null)}
              type="button"
            >
              ×
            </button>
          </header>
          {canManage && (
            <form onSubmit={addActivity}>
              <label>
                {t.activityType}
                <select className="ui-select" name="type">
                  <option value="call">{t.call}</option>
                  <option value="visit">{t.visit}</option>
                  <option value="message">{t.message}</option>
                  <option value="note">{t.note}</option>
                </select>
              </label>
              <label>
                {t.activityNote}
                <textarea className="ui-input" name="note" required maxLength={4000} />
              </label>
              <button className="ui-button ui-button--primary">{t.addActivity}</button>
            </form>
          )}
          <ol>
            {activities.map((item) => (
              <li key={item.id}>
                <strong>{t[item.type as 'call' | 'visit' | 'message' | 'note'] ?? t.note}</strong>
                <time dateTime={item.at}>
                  {new Date(item.at).toLocaleString(locale === 'hi' ? 'hi-IN' : 'en-IN')}
                </time>
                <p>{item.note}</p>
              </li>
            ))}
          </ol>
        </section>
      )}
    </main>
  );
}
