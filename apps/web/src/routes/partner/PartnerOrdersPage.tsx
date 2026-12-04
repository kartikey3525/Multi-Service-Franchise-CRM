import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../lib/api';
import messages from '../../messages/en.json';
import { useDocumentTitle } from '../../lib/useDocumentTitle';

type Item = { id: string; number: string; status: string; submittedAt: string | null };
const copy = messages.partnerArea;
const detailCopy = messages.orderDetail;

export function PartnerOrdersPage() {
  useDocumentTitle(copy.ordersPageTitle);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void apiRequest<{ items: Item[] }>('/orders')
      .then((result) => {
        if (active) setItems(result.items);
      })
      .catch(() => {
        if (active) setError(copy.ordersLoadFailed);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);
  return (
    <main className="admin-content partner-orders-page" aria-labelledby="partner-orders-title">
      <header className="page-heading">
        <div>
          <p className="eyebrow">{copy.workspace}</p>
          <h1 id="partner-orders-title">{copy.orders}</h1>
          <p>{copy.ordersDescription}</p>
        </div>
        <Link className="button button--quiet" to="/partner/orders/new">
          {copy.newOrder}
        </Link>
      </header>
      {loading ? <p role="status">{detailCopy.loading}</p> : null}
      {error ? (
        <p role="alert" className="form-error">
          {error}
        </p>
      ) : null}
      {!loading && !error && !items.length ? (
        <section className="order-detail-empty-card">
          <h2>{copy.noOrdersTitle}</h2>
          <p>{copy.noOrdersDescription}</p>
          <Link className="text-link" to="/partner/orders/new">
            {copy.newOrder} →
          </Link>
        </section>
      ) : null}
      {items.length ? (
        <ul className="partner-orders-list">
          {items.map((item) => (
            <li key={item.id}>
              <div>
                <span className="eyebrow">{detailCopy.title}</span>
                <strong>{item.number}</strong>
                <span>
                  {item.submittedAt
                    ? new Intl.DateTimeFormat('en-IN', {
                        dateStyle: 'medium',
                        timeZone: 'Asia/Kolkata',
                      }).format(new Date(item.submittedAt))
                    : detailCopy.notSubmitted}
                </span>
              </div>
              <span className={`order-status order-status--${item.status}`}>
                {detailCopy.statuses[item.status as keyof typeof detailCopy.statuses] ??
                  item.status}
              </span>
              <Link className="text-link" to={`/partner/orders/${item.id}`}>
                {detailCopy.openOrder} →
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </main>
  );
}
