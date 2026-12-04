import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { apiRequest } from '../../lib/api';
import en from '../../messages/en.json';
import hi from '../../messages/hi.json';

type Customer = { id: string; name: string };
type Reminder = {
  id: string;
  customerId: string;
  customerName: string | null;
  kind: string;
  dueOn: string;
  message: string;
  doneAt: string | null;
  notifiedAt: string | null;
};
type ReminderCopy = typeof en.partnerReminders;

function dateKey(date: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);
}

export function PartnerRemindersPage() {
  const [hindi, setHindi] = useState(false);
  const copy: ReminderCopy = hindi ? hi.partnerReminders : en.partnerReminders;
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [items, setItems] = useState<Reminder[]>([]);
  const [selectedDay, setSelectedDay] = useState(dateKey(new Date()));
  const [draft, setDraft] = useState({
    customerId: '',
    kind: '',
    dueDate: dateKey(new Date()),
    message: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const selectedStart = new Date(`${selectedDay}T00:00:00+05:30`);
  const weekDays = Array.from({ length: 7 }, (_value, index) => {
    const day = new Date(selectedStart.getTime() + index * 86_400_000);
    return { key: dateKey(day), day };
  });

  async function load() {
    const start = new Date(`${selectedDay}T00:00:00+05:30`);
    const end = new Date(start.getTime() + 6 * 86_400_000);
    const through = dateKey(end);
    const [customerResult, reminderResult] = await Promise.all([
      apiRequest<{ items: Customer[] }>('/customers'),
      apiRequest<{ items: Reminder[] }>(`/reminders?from=${selectedDay}&through=${through}`),
    ]);
    setCustomers(customerResult.items);
    setItems(reminderResult.items);
    setDraft((current) => ({
      ...current,
      customerId: current.customerId || customerResult.items[0]?.id || '',
    }));
  }

  useEffect(() => {
    void load().catch(() => setError(copy.loadFailed));
  }, [selectedDay]);

  useEffect(() => {
    document.title = copy.title;
  }, [copy.title]);

  const visibleItems = useMemo(
    () => items.filter((item) => dateKey(new Date(item.dueOn)) === selectedDay),
    [items, selectedDay],
  );

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest('/reminders', { method: 'POST', body: JSON.stringify(draft) });
      setNotice(copy.saved);
      setDraft((current) => ({ ...current, kind: '', message: '' }));
      await load();
    } catch {
      setError(copy.saveFailed);
    } finally {
      setBusy(false);
    }
  }

  async function complete(id: string) {
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/reminders/${id}/complete`, { method: 'POST' });
      await load();
    } catch {
      setError(copy.saveFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="admin-content crm-reminders-page" aria-labelledby="crm-reminders-title">
      <header className="page-heading">
        <div>
          <p className="eyebrow">{copy.eyebrow}</p>
          <h1 id="crm-reminders-title">{copy.title}</h1>
          <p>{copy.subtitle}</p>
        </div>
        <button
          type="button"
          className="button-secondary"
          onClick={() => setHindi((value) => !value)}
          aria-label={copy.changeLanguage}
        >
          {hindi ? copy.languageEnglish : copy.languageHindi}
        </button>
      </header>
      <div className="crm-reminders-grid">
        <section
          className="user-card crm-reminder-editor"
          aria-labelledby="crm-reminder-form-title"
        >
          <h2 id="crm-reminder-form-title">{copy.newReminder}</h2>
          <form onSubmit={(event) => void create(event)}>
            <label>
              {copy.customer}
              <select
                required
                value={draft.customerId}
                onChange={(event) => setDraft({ ...draft, customerId: event.target.value })}
              >
                <option value="">{copy.chooseCustomer}</option>
                {customers
                  .filter((item) => item.id)
                  .map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              {copy.kind}
              <input
                required
                maxLength={80}
                value={draft.kind}
                onChange={(event) => setDraft({ ...draft, kind: event.target.value })}
                placeholder={copy.kindExample}
              />
            </label>
            <label>
              {copy.dueDate}
              <input
                required
                type="date"
                value={draft.dueDate}
                onChange={(event) => {
                  setDraft({ ...draft, dueDate: event.target.value });
                  setSelectedDay(event.target.value);
                }}
              />
            </label>
            <label>
              {copy.note}
              <textarea
                required
                maxLength={1000}
                value={draft.message}
                onChange={(event) => setDraft({ ...draft, message: event.target.value })}
                rows={3}
              />
            </label>
            <button className="button-primary" disabled={busy || !customers.length}>
              {busy ? copy.saving : copy.create}
            </button>
            {!customers.length && <p className="form-hint">{copy.noCustomers}</p>}
          </form>
        </section>
        <section
          className="user-card crm-reminder-calendar"
          aria-labelledby="crm-reminder-calendar-title"
        >
          <div className="crm-reminder-calendar-head">
            <div>
              <p className="eyebrow">{copy.calendarEyebrow}</p>
              <h2 id="crm-reminder-calendar-title">{copy.calendar}</h2>
            </div>
            <label>
              {copy.day}
              <input
                type="date"
                value={selectedDay}
                onChange={(event) => setSelectedDay(event.target.value)}
              />
            </label>
          </div>
          <p className="form-hint">{copy.timezone}</p>
          <div className="crm-reminder-days" role="group" aria-label={copy.week}>
            {weekDays.map(({ key, day }) => (
              <button
                key={key}
                type="button"
                className="button-secondary"
                aria-pressed={key === selectedDay}
                onClick={() => setSelectedDay(key)}
              >
                <span>
                  {new Intl.DateTimeFormat(hindi ? 'hi-IN' : 'en-IN', {
                    weekday: 'short',
                    timeZone: 'Asia/Kolkata',
                  }).format(day)}
                </span>
                <strong>
                  {new Intl.DateTimeFormat(hindi ? 'hi-IN' : 'en-IN', {
                    day: 'numeric',
                    timeZone: 'Asia/Kolkata',
                  }).format(day)}
                </strong>
              </button>
            ))}
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {notice && (
            <p className="form-success" role="status">
              {notice}
            </p>
          )}
          {visibleItems.length ? (
            <ul className="crm-reminder-list">
              {visibleItems.map((item) => (
                <li key={item.id} className={item.doneAt ? 'is-complete' : ''}>
                  <div>
                    <strong>{item.customerName ?? copy.customerUnavailable}</strong>
                    <span>{item.kind}</span>
                    <p>{item.message}</p>
                  </div>
                  {item.doneAt ? (
                    <span className="crm-reminder-status">{copy.done}</span>
                  ) : (
                    <button
                      type="button"
                      className="button-secondary"
                      disabled={busy}
                      onClick={() => void complete(item.id)}
                    >
                      {copy.complete}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <div className="crm-reminder-empty">
              <strong>{copy.emptyTitle}</strong>
              <p>{copy.emptyDescription}</p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
