import { useEffect, useState } from 'react';
import { AreaLayout } from '../../components/AreaLayout';
import { apiRequest } from '../../lib/api';
import messages from '../../messages/en.json';
import { EmptyState } from '../../components/ui';
import { Link } from 'react-router-dom';
import { useDocumentTitle } from '../../lib/useDocumentTitle';

type PublicPlan = {
  id: string;
  name: string;
  tier: string;
  priceMinPaise: number;
  priceMaxPaise: number;
  idQuota: number | null;
};

export function PlansPage() {
  useDocumentTitle(messages.plansPage.pageTitle);
  const [plans, setPlans] = useState<PublicPlan[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    void apiRequest<{ items: PublicPlan[] }>('/plans')
      .then(({ items }) => setPlans(items))
      .catch(() => setError(messages.plansPage.loadFailed))
      .finally(() => setLoading(false));
  }, []);
  return (
    <AreaLayout area="public">
      <main className="public-page public-plans" aria-labelledby="plans-title">
        <header className="public-page-heading">
          <p className="eyebrow">{messages.plans}</p>
          <h1 id="plans-title">{messages.plansPage.title}</h1>
          <p>{messages.plansPage.description}</p>
        </header>
        {error ? (
          <p role="alert" className="form-error">
            {error}
          </p>
        ) : null}
        {loading ? <p role="status">{messages.plansPage.loading}</p> : null}
        {plans.length === 0 && !error && !loading ? (
          <EmptyState
            title={messages.plansPage.unavailableTitle}
            description={messages.plansPage.unavailableDescription}
            action={
              <Link className="text-link" to="/services">
                {messages.plansPage.servicesLink} →
              </Link>
            }
          />
        ) : null}
        <div className="plan-grid">
          {plans.map((plan) => (
            <article className="plan-card" key={plan.id}>
              <p className="eyebrow">{plan.tier}</p>
              <h2>{plan.name}</h2>
              <p>
                {messages.plansPage.priceRange
                  .replace('{{minimum}}', formatRupees(plan.priceMinPaise))
                  .replace('{{maximum}}', formatRupees(plan.priceMaxPaise))}
              </p>
              <p>
                {plan.idQuota === null
                  ? messages.plansPage.unlimitedIds
                  : messages.plansPage.idQuota.replace('{{count}}', String(plan.idQuota))}
              </p>
            </article>
          ))}
        </div>
      </main>
    </AreaLayout>
  );
}

function formatRupees(paise: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
}
