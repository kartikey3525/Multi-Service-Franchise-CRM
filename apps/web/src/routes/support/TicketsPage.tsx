import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Card, EmptyState, FormField, Input, Skeleton, Toast } from '../../components/ui';
import { apiRequest, ApiRequestError } from '../../lib/api';
import en from '../../messages/en.json';
import hi from '../../messages/hi.json';

type Status = 'open' | 'in_progress' | 'resolved';
type Ticket = {
  id: string;
  number: string;
  category: string;
  status: Status;
  slaDueAt: string;
  assigned: boolean;
};
type Detail = Ticket & {
  subject: string;
  order?: { number: string } | null;
  messages: {
    id: string;
    body: string;
    authorKind: 'partner' | 'admin';
    createdAt: string;
    attachments: { id: string; contentType: string }[];
  }[];
};
type Queue = {
  items: Ticket[];
  categories: string[];
  orders: { id: string; number: string }[];
  agents: { id: string; position: number }[];
  notices: { ticketId: string; createdAt: string }[];
};
const statuses = ['open', 'in_progress', 'resolved'] as const;

export function TicketsPage({ area }: { area: 'admin' | 'partner' }) {
  const [canWrite, setCanWrite] = useState(false);
  useEffect(() => {
    let current = true;
    void apiRequest<{ permissions?: string[] }>('/auth/me')
      .then((session) => {
        if (current) setCanWrite(Boolean(session.permissions?.includes('support.manage')));
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, []);
  const [hindi, setHindi] = useState(false);
  const copy = (hindi ? hi : en).supportTickets;
  const endpoint = area === 'admin' ? '/admin/tickets' : '/tickets';
  const [queue, setQueue] = useState<Queue>();
  const [detail, setDetail] = useState<Detail>();
  const [active, setActive] = useState('');
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);
  const [messagePage, setMessagePage] = useState(1);
  const [closed, setClosed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(false);
  const [uploadExpired, setUploadExpired] = useState(false);
  const pending = useRef<{ payload: string; key: string; files: File[] } | null>(null);

  function failed(caught: unknown) {
    if (caught instanceof ApiRequestError && caught.status === 423) {
      setClosed(true);
      setQueue(undefined);
      setDetail(undefined);
    } else setError(caught instanceof ApiRequestError ? caught.code : 'REQUEST_FAILED');
  }

  useEffect(() => {
    let current = true;
    setLoading(true);
    setQueue(undefined);
    setError('');
    const query = new URLSearchParams({
      page: String(page),
      ...(filter ? { status: filter } : {}),
    });
    void apiRequest<Queue>(endpoint + '?' + query)
      .then(
        (data) => {
          if (current) {
            setClosed(false);
            setQueue(data);
          }
        },
        (error) => {
          if (current) failed(error);
        },
      )
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [endpoint, filter, page, notice]);

  useEffect(() => {
    let current = true;
    setDetail(undefined);
    if (active)
      void apiRequest<Detail>(endpoint + '/' + active + '?page=' + messagePage).then(
        (data) => {
          if (current) setDetail(data);
        },
        (error) => {
          if (current) failed(error);
        },
      );
    return () => {
      current = false;
    };
  }, [endpoint, active, messagePage, notice]);

  function select(id: string) {
    if (busy || pending.current) return;
    setMessagePage(1);
    setActive(id);
  }

  function headers(key?: string) {
    return {
      'content-type': 'application/json',
      'x-csrf-token': sessionStorage.getItem('crm_csrf_token') ?? '',
      ...(key ? { 'Idempotency-Key': key } : {}),
    };
  }

  async function write(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const files = Array.from((form.elements.namedItem('files') as HTMLInputElement).files ?? []);
    const path = active ? endpoint + '/' + active + '/messages' : endpoint;
    const payload = JSON.stringify({
      body: values.get('body'),
      files: files.map((file) => ({ contentType: file.type, size: file.size })),
      ...(!active
        ? {
            subject: values.get('subject'),
            category: values.get('category'),
            ...(values.get('orderId') ? { orderId: values.get('orderId') } : {}),
          }
        : {}),
    });
    if (
      pending.current?.payload !== payload ||
      files.some((file, index) => file !== pending.current?.files[index])
    )
      pending.current = { payload, key: crypto.randomUUID(), files };
    setBusy(true);
    setError('');
    try {
      const result = await apiRequest<{
        id: string;
        expiredUpload: boolean;
        uploads: { slot: number; url: string; contentType: string }[];
      }>(path, { method: 'POST', body: payload, headers: headers(pending.current.key) });
      for (const upload of result.uploads) {
        const response = await fetch(upload.url, {
          method: 'PUT',
          headers: { 'Content-Type': upload.contentType, 'If-None-Match': '*' },
          body: files[upload.slot] ?? null,
        });
        if (!response.ok && response.status !== 412) throw new Error('Upload failed');
      }
      pending.current = null;
      setUploadExpired(result.expiredUpload);
      form.reset();
      setActive(result.id);
      setMessagePage(1);
      setNotice((previous) => !previous);
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.status < 500) pending.current = null;
      failed(caught);
    } finally {
      setBusy(false);
    }
  }

  async function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      await apiRequest(endpoint + '/' + active, {
        method: 'PATCH',
        headers: headers(),
        body: JSON.stringify({
          status: values.get('status'),
          ...(values.get('agent') ? { assignedTo: values.get('agent') } : {}),
        }),
      });
      setNotice((previous) => !previous);
    } catch (caught) {
      failed(caught);
    } finally {
      setBusy(false);
    }
  }

  async function download(messageId: string, attachmentId: string) {
    try {
      const { url } = await apiRequest<{ url: string }>(
        endpoint +
          '/' +
          active +
          '/messages/' +
          messageId +
          '/attachments/' +
          attachmentId +
          '/url',
      );
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
    } catch (caught) {
      failed(caught);
    }
  }

  const date = (value: string) =>
    new Intl.DateTimeFormat(hindi ? 'hi-IN' : 'en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Kolkata',
    }).format(new Date(value));

  return (
    <main className="admin-content support-workspace" aria-labelledby="support-heading">
      <header className="page-heading">
        <div>
          <h1 id="support-heading">{area === 'admin' ? copy.queue : copy.title}</h1>
          <p>{copy.intro}</p>
        </div>
        <Button tone="quiet" aria-label={copy.language} onClick={() => setHindi(!hindi)}>
          {hindi ? 'English' : 'हिन्दी'}
        </Button>
      </header>
      {closed && <EmptyState title={copy.closed} description={copy.closedHelp} />}
      {error && (
        <Toast tone="error">{error === 'TICKET_NOT_FOUND' ? copy.unavailable : copy.error}</Toast>
      )}
      {uploadExpired && <Toast tone="error">{copy.uploadExpired}</Toast>}
      {loading && <Skeleton label={copy.loading} lines={3} />}
      {queue && !closed && (
        <div className="support-grid">
          <Card className="support-panel">
            <h2>{copy.list}</h2>
            <FormField id="ticket-filter" label={copy.status}>
              <select
                value={filter}
                onChange={(event) => {
                  setFilter(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">{copy.all}</option>
                {statuses.map((status) => (
                  <option value={status} key={status}>
                    {copy.statuses[status]}
                  </option>
                ))}
              </select>
            </FormField>
            {area === 'partner' && canWrite && (
              <Button tone="quiet" disabled={busy} onClick={() => select('')}>
                {copy.create}
              </Button>
            )}
            {queue.items.length ? (
              <ul>
                {queue.items.map((ticket) => (
                  <li key={ticket.id}>
                    <Button
                      tone="quiet"
                      aria-pressed={ticket.id === active}
                      onClick={() => select(ticket.id)}
                    >
                      {ticket.number}
                    </Button>
                    <p>
                      {copy.statuses[ticket.status]} · {date(ticket.slaDueAt)}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p>{copy.empty}</p>
            )}
            {page > 1 && (
              <Button tone="quiet" onClick={() => setPage(page - 1)}>
                {copy.previous}
              </Button>
            )}
            {queue.items.length === 50 && (
              <Button tone="quiet" onClick={() => setPage(page + 1)}>
                {copy.next}
              </Button>
            )}
            {queue.notices.length > 0 && (
              <section>
                <h3>{copy.updates}</h3>
                <ul>
                  {queue.notices.map((item, index) => (
                    <li key={index}>
                      <Button tone="quiet" onClick={() => select(item.ticketId)}>
                        {copy.openUpdate} · {date(item.createdAt)}
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </Card>
          <Card className="support-panel">
            {detail && (
              <section>
                <h2>{detail.subject}</h2>
                <p>
                  {copy.statuses[detail.status]} · {copy.due} {date(detail.slaDueAt)}
                </p>
                {detail.order && (
                  <p>
                    {copy.linkedOrder} · {detail.order.number}
                  </p>
                )}
                {area === 'admin' && canWrite && (
                  <form key={detail.id + detail.status} onSubmit={update} className="support-form">
                    <FormField id="ticket-agent" label={copy.agent}>
                      <select name="agent">
                        <option value="">
                          {detail.assigned ? copy.keepAgent : copy.unassigned}
                        </option>
                        {queue.agents.map((agent) => (
                          <option key={agent.id} value={agent.id}>
                            {copy.agent} {agent.position}
                          </option>
                        ))}
                      </select>
                    </FormField>
                    <FormField id="ticket-status" label={copy.status}>
                      <select defaultValue={detail.status} name="status">
                        {statuses
                          .filter(
                            (status) =>
                              status === detail.status ||
                              (detail.status === 'in_progress'
                                ? status !== 'in_progress'
                                : status === 'in_progress'),
                          )
                          .map((status) => (
                            <option key={status} value={status}>
                              {copy.statuses[status]}
                            </option>
                          ))}
                      </select>
                    </FormField>
                    <Button type="submit" disabled={busy}>
                      {copy.save}
                    </Button>
                  </form>
                )}
                <h3>{copy.messages}</h3>
                <ul>
                  {detail.messages.map((message) => (
                    <li key={message.id}>
                      <strong>
                        {copy.authors[message.authorKind]} · {date(message.createdAt)}
                      </strong>
                      <p className="support-message">{message.body}</p>
                      {message.attachments.map((attachment, index) => (
                        <Button
                          key={attachment.id}
                          tone="quiet"
                          onClick={() => void download(message.id, attachment.id)}
                        >
                          {copy.download} {index + 1}
                        </Button>
                      ))}
                    </li>
                  ))}
                </ul>
                {messagePage > 1 && (
                  <Button tone="quiet" onClick={() => setMessagePage(messagePage - 1)}>
                    {copy.previous}
                  </Button>
                )}
                {detail.messages.length === 50 && (
                  <Button tone="quiet" onClick={() => setMessagePage(messagePage + 1)}>
                    {copy.next}
                  </Button>
                )}
              </section>
            )}
            {canWrite &&
              ((detail && detail.status !== 'resolved') || (!active && area === 'partner')) && (
                <form key={active} onSubmit={write} className="support-form">
                  <h2>{active ? copy.reply : copy.create}</h2>
                  {!active && (
                    <>
                      <FormField id="ticket-category" label={copy.category}>
                        <select name="category" required>
                          <option value="">{copy.choose}</option>
                          {queue.categories.map((category) => (
                            <option key={category}>{category}</option>
                          ))}
                        </select>
                      </FormField>
                      <FormField id="ticket-subject" label={copy.subject}>
                        <Input name="subject" maxLength={160} required />
                      </FormField>
                      {queue.orders?.length > 0 && (
                        <FormField id="ticket-order" label={copy.order}>
                          <select name="orderId">
                            <option value="">{copy.noOrder}</option>
                            {queue.orders.map((order) => (
                              <option key={order.id} value={order.id}>
                                {order.number}
                              </option>
                            ))}
                          </select>
                        </FormField>
                      )}
                    </>
                  )}
                  <FormField id="ticket-body" label={copy.body}>
                    <textarea name="body" required maxLength={3000} rows={4} />
                  </FormField>
                  <FormField id="ticket-files" label={copy.files}>
                    <Input
                      name="files"
                      type="file"
                      multiple
                      accept="application/pdf,image/jpeg,image/png"
                    />
                  </FormField>
                  <Button type="submit" disabled={busy}>
                    {busy ? copy.loading : copy.send}
                  </Button>
                </form>
              )}
            {!active && (area === 'admin' || !canWrite) && <p>{copy.pick}</p>}
          </Card>
        </div>
      )}
    </main>
  );
}
