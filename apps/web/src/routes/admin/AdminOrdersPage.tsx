import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../../lib/api';
import messages from '../../messages/en.json';
import { Link } from 'react-router-dom';

const copy = messages.adminArea.orderQueue;
type QueueItem = {
  id: string;
  number: string;
  partnerId: string;
  serviceId: string;
  status: string;
  assignedTo: string | null;
  submittedAt: string | null;
  slaDueAt: string | null;
  slaPausedTotalSubmittedSec: number;
  queryOpen: boolean;
  totalPaise: number;
};
type Processor = { id: string; name: string };
type QueueResponse = {
  items: QueueItem[];
  page: number;
  pageSize: number;
  total: number;
  processors: Processor[];
  assignmentGateOpen: boolean;
};

function money(paise: number) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
}

export function AdminOrdersPage() {
  const [data, setData] = useState<QueueResponse>({
    items: [],
    page: 1,
    pageSize: 25,
    total: 0,
    processors: [],
    assignmentGateOpen: false,
  });
  const [status, setStatus] = useState('submitted');
  const [assignment, setAssignment] = useState('all');
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = new URLSearchParams({ page: '1', pageSize: '25' });
      if (status) query.set('status', status);
      if (assignment !== 'all') query.set('assignedTo', assignment);
      setData(await apiRequest<QueueResponse>(`/admin/orders?${query.toString()}`));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : copy.loadFailed);
    } finally {
      setLoading(false);
    }
  }, [status, assignment]);
  useEffect(() => {
    void load();
  }, [load]);

  async function assign(orderId: string, mode: 'manual' | 'round-robin', userId?: string) {
    setBusyId(orderId);
    setError('');
    setNotice('');
    try {
      await apiRequest(
        `/admin/orders/${orderId}/${mode === 'manual' ? 'assign' : 'assign-round-robin'}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          ...(userId ? { body: JSON.stringify({ userId }) } : {}),
        },
      );
      setNotice(copy.assignmentSaved);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : copy.assignmentFailed);
    } finally {
      setBusyId('');
    }
  }

  return (
    <main className="admin-content order-queue-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">{copy.eyebrow}</p>
          <h1>{copy.title}</h1>
          <p>{copy.description}</p>
        </div>
        <button
          className="button button--quiet"
          type="button"
          onClick={() => void load()}
          disabled={loading}
        >
          {copy.refresh}
        </button>
      </header>

      <aside className="order-queue-note" role="note">
        <span className="order-queue-note__marker" aria-hidden="true" />
        <div>
          <strong>{copy.syntheticBoundary}</strong>
          <p>{copy.syntheticBoundaryDescription}</p>
        </div>
      </aside>
      {!data.assignmentGateOpen ? (
        <p className="order-assignment-gate" role="status">
          {copy.assignmentGateClosed}
        </p>
      ) : data.processors.length === 0 ? (
        <p className="order-assignment-gate" role="status">
          {copy.noEligibleProcessors}
        </p>
      ) : null}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="form-notice">
          {notice}
        </p>
      )}

      <section className="user-card order-queue-panel" aria-labelledby="order-queue-heading">
        <div className="order-queue-toolbar">
          <div>
            <p className="eyebrow">{copy.worklist}</p>
            <h2 id="order-queue-heading">
              {copy.orders} <span className="order-queue-count">{data.total}</span>
            </h2>
          </div>
          <div className="order-queue-filters">
            <label>
              {copy.statusFilter}
              <select value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="">{copy.allStatuses}</option>
                <option value="submitted">{copy.submitted}</option>
                <option value="assigned">{copy.assigned}</option>
                <option value="in_process">{copy.inProcess}</option>
                <option value="query">{copy.query}</option>
              </select>
            </label>
            <label>
              {copy.assignmentFilter}
              <select value={assignment} onChange={(event) => setAssignment(event.target.value)}>
                <option value="all">{copy.allAssignments}</option>
                <option value="unassigned">{copy.unassigned}</option>
              </select>
            </label>
          </div>
        </div>

        {loading ? (
          <div className="order-queue-state" role="status">
            {copy.loading}
          </div>
        ) : data.items.length === 0 ? (
          <div className="order-queue-empty">
            <span aria-hidden="true">—</span>
            <h3>{copy.emptyTitle}</h3>
            <p>{copy.emptyDescription}</p>
          </div>
        ) : (
          <div className="order-queue-list">
            {data.items.map((item) => {
              return (
                <article className="order-queue-card" key={item.id}>
                  <div className="order-queue-card__main">
                    <div className="order-queue-card__title">
                      <div>
                        <span className="eyebrow">{copy.orderNumber}</span>
                        <h3>{item.number}</h3>
                      </div>
                      <span className={`order-status order-status--${item.status}`}>
                        {copy[item.status as keyof typeof copy] ?? item.status}
                      </span>
                    </div>
                    <dl>
                      <div>
                        <dt>{copy.partner}</dt>
                        <dd>{item.partnerId.slice(-8)}</dd>
                      </div>
                      <div>
                        <dt>{copy.service}</dt>
                        <dd>{item.serviceId.slice(-8)}</dd>
                      </div>
                      <div>
                        <dt>{copy.amount}</dt>
                        <dd>{money(item.totalPaise)}</dd>
                      </div>
                      <div>
                        <dt>{copy.slaDue}</dt>
                        <dd>
                          {item.slaDueAt
                            ? new Intl.DateTimeFormat('en-IN', {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                                timeZone: 'Asia/Kolkata',
                              }).format(new Date(item.slaDueAt))
                            : copy.notSet}
                          {item.queryOpen ? (
                            <span className="order-query-paused"> · {copy.paused}</span>
                          ) : null}
                        </dd>
                      </div>
                    </dl>
                  </div>
                  <div className="order-queue-card__actions">
                    <Link className="button button--quiet" to={`/admin/orders/${item.id}`}>
                      {messages.orderDetail.openOrder}
                    </Link>
                    <label>
                      {copy.assignee}
                      <select
                        aria-label={`${copy.assignee} ${item.number}`}
                        value={item.assignedTo ?? ''}
                        disabled={busyId === item.id || data.processors.length === 0}
                        onChange={(event) => {
                          if (event.target.value)
                            void assign(item.id, 'manual', event.target.value);
                        }}
                      >
                        <option value="">{copy.unassigned}</option>
                        {data.processors.map((entry) => (
                          <option key={entry.id} value={entry.id}>
                            {entry.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      className="button button--quiet"
                      type="button"
                      disabled={busyId === item.id || data.processors.length === 0}
                      onClick={() => void assign(item.id, 'round-robin')}
                    >
                      {busyId === item.id ? copy.assigning : copy.roundRobin}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
