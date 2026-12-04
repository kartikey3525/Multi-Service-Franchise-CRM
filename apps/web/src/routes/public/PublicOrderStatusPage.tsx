import { useEffect, useState } from 'react';
import { Button } from '../../components/ui';
import { apiRequest } from '../../lib/api';
import en from '../../messages/en.json';
import hi from '../../messages/hi.json';

type PublicStatus = Readonly<{
  order: { reference: string; status: string };
  timeline: Array<{ event: string; occurredAt: string }>;
  outputs: Array<{ id: string; type: string; contentType: string; size: number }>;
}>;

export function PublicOrderStatusPage() {
  const [locale, setLocale] = useState<'en' | 'hi'>('en');
  const copy = locale === 'hi' ? hi.customerStatus : en.customerStatus;
  const [token] = useState(() => window.location.hash.slice(1));
  const [data, setData] = useState<PublicStatus | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [downloading, setDownloading] = useState('');

  useEffect(() => {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
      setState('unavailable');
      return;
    }
    void apiRequest<PublicStatus>('/public/order-status/view', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    })
      .then((result) => {
        setData(result);
        setState('ready');
      })
      .catch(() => setState('unavailable'));
  }, [token]);

  useEffect(() => {
    document.title = copy.pageTitle;
  }, [copy.pageTitle]);

  async function download(documentId: string) {
    if (!token) return;
    setDownloading(documentId);
    try {
      const result = await apiRequest<{ url: string }>(
        `/public/order-status/documents/${documentId}/url`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ token }),
        },
      );
      window.location.assign(result.url);
    } catch {
      setState('unavailable');
      setData(null);
    } finally {
      setDownloading('');
    }
  }

  const statuses = copy.statuses as Record<string, string>;
  const statusLabel = data ? (statuses[data.order.status] ?? copy.updateRecorded) : '';
  return (
    <main className="public-page customer-status-page" lang={locale === 'hi' ? 'hi' : 'en'}>
      <div className="customer-status-toolbar">
        <span className="eyebrow">{copy.eyebrow}</span>
        <label className="locale-control" htmlFor="customer-status-locale">
          {copy.language}
          <select
            id="customer-status-locale"
            value={locale}
            onChange={(event) => setLocale(event.target.value as 'en' | 'hi')}
          >
            <option value="en">English</option>
            <option value="hi">हिन्दी</option>
          </select>
        </label>
      </div>
      <header className="public-page-heading">
        <h1>{copy.title}</h1>
        <p>{copy.description}</p>
      </header>
      {state === 'loading' ? <p role="status">{copy.loading}</p> : null}
      {state === 'unavailable' ? (
        <section className="customer-status-empty" role="status" aria-live="polite">
          <span aria-hidden="true" className="customer-status-mark">
            —
          </span>
          <h2>{copy.unavailableTitle}</h2>
          <p>{copy.unavailableDescription}</p>
        </section>
      ) : null}
      {data ? (
        <>
          <section className="customer-status-summary" aria-label={copy.summary}>
            <div>
              <span>{copy.reference}</span>
              <strong>{data.order.reference}</strong>
            </div>
            <div>
              <span>{copy.currentStatus}</span>
              <strong className="customer-status-pill">{statusLabel}</strong>
            </div>
          </section>
          <div className="customer-status-grid">
            <section className="customer-status-panel" aria-labelledby="customer-status-timeline">
              <p className="eyebrow">{copy.progress}</p>
              <h2 id="customer-status-timeline">{copy.timeline}</h2>
              {data.timeline.length ? (
                <ol className="customer-status-timeline">
                  {data.timeline.map((event, index) => (
                    <li key={`${event.occurredAt}-${index}`}>
                      <span className="customer-status-dot" aria-hidden="true" />
                      <div>
                        <strong>
                          {copy.events[event.event as keyof typeof copy.events] ??
                            copy.updateRecorded}
                        </strong>
                        <time dateTime={event.occurredAt}>
                          {new Intl.DateTimeFormat(locale === 'hi' ? 'hi-IN' : 'en-IN', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                            timeZone: 'Asia/Kolkata',
                          }).format(new Date(event.occurredAt))}
                        </time>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="customer-status-muted">{copy.noUpdates}</p>
              )}
            </section>
            <section className="customer-status-panel" aria-labelledby="customer-status-files">
              <p className="eyebrow">{copy.sharedOnly}</p>
              <h2 id="customer-status-files">{copy.documents}</h2>
              {data.outputs.length ? (
                <ul className="customer-status-files">
                  {data.outputs.map((file) => (
                    <li key={file.id}>
                      <div>
                        <strong>{file.type}</strong>
                        <span>
                          {formatBytes(file.size)} · {file.contentType}
                        </span>
                      </div>
                      <Button
                        tone="quiet"
                        type="button"
                        disabled={downloading === file.id}
                        onClick={() => void download(file.id)}
                      >
                        {downloading === file.id ? copy.preparing : copy.download}
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="customer-status-muted">{copy.noDocuments}</p>
              )}
            </section>
          </div>
          <p className="customer-status-privacy">{copy.privacy}</p>
        </>
      ) : null}
    </main>
  );
}

function formatBytes(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
