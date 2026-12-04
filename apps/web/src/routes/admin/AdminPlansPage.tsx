import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../../lib/api';
import messages from '../../messages/en.json';

const copy = messages.adminArea;
type Plan = {
  id: string;
  key: string;
  name: string;
  tier: 'retailer' | 'distributor' | 'master_distributor';
  priceMinPaise: number;
  priceMaxPaise: number;
  idQuota: number | null;
  gstRateBp: number;
  active: boolean;
  needsReview: boolean;
  archivedAt: string | null;
};

export function AdminPlansPage() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function load() {
    setLoading(true);
    try {
      const response = await apiRequest<{ items: Plan[] }>('/admin/plans');
      setPlans(response.items);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load().catch(() => setError(copy.loadPlansFailed));
  }, []);

  async function save(event: FormEvent<HTMLFormElement>, plan?: Plan) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = {
      key: String(data.get('key')),
      name: String(data.get('name')),
      tier: String(data.get('tier')),
      priceMinPaise: Number(data.get('priceMinPaise')),
      priceMaxPaise: Number(data.get('priceMaxPaise')),
      idQuota: data.get('idQuota') === '' ? null : Number(data.get('idQuota')),
      gstRateBp: Number(data.get('gstRateBp')),
    };
    try {
      setError('');
      setNotice('');
      await apiRequest(plan ? `/admin/plans/${plan.id}` : '/admin/plans', {
        method: plan ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          plan
            ? {
                name: value.name,
                priceMinPaise: value.priceMinPaise,
                priceMaxPaise: value.priceMaxPaise,
                idQuota: value.idQuota,
                gstRateBp: value.gstRateBp,
              }
            : value,
        ),
      });
      setNotice(copy.planSaved);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.savePlanFailed);
    }
  }

  async function archive(plan: Plan) {
    try {
      setError('');
      setNotice('');
      await apiRequest(`/admin/plans/${plan.id}`, { method: 'DELETE' });
      setNotice(copy.planArchived);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.savePlanFailed);
    }
  }

  return (
    <main className="admin-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{copy.billing}</p>
          <h1>{copy.plans}</h1>
          <p>{copy.plansDescription}</p>
        </div>
        <button
          className="button button--quiet"
          onClick={() => void load()}
          aria-label={copy.refresh}
        >
          {messages.adminArea.refresh}
        </button>
      </div>
      {error ? (
        <p role="alert" className="form-error">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="form-notice">
          {notice}
        </p>
      ) : null}
      <section className="user-card">
        <h2>{copy.newDraftPlan}</h2>
        <p className="muted-copy">{copy.draftNeedsReview}</p>
        <PlanForm onSubmit={(event) => void save(event)} />
      </section>
      {loading ? (
        <section className="user-card" role="status" aria-busy="true">
          {copy.loadingPlans}
        </section>
      ) : plans.length === 0 ? (
        <section className="user-card plan-empty">
          <strong>{copy.noPlansDrafts}</strong>
          <p>{copy.plansDescription}</p>
        </section>
      ) : (
        <div className="user-list">
          {plans.map((plan) => (
            <section className="user-card" key={plan.id}>
              <div className="user-card-heading">
                <div>
                  <strong>{plan.name}</strong>
                  <span>
                    {plan.key} · {plan.tier}
                  </span>
                </div>
                <span className="status status--pending_payment">
                  {plan.archivedAt ? copy.archivedPlan : copy.draftNeedsReview}
                </span>
              </div>
              <PlanForm
                plan={plan}
                disabled={Boolean(plan.archivedAt)}
                onSubmit={(event) => void save(event, plan)}
              />
              <button
                className="button button--quiet"
                type="button"
                disabled={Boolean(plan.archivedAt)}
                onClick={() => void archive(plan)}
              >
                {copy.archivePlan}
              </button>
            </section>
          ))}
        </div>
      )}
    </main>
  );
}

function PlanForm({
  plan,
  disabled = false,
  onSubmit,
}: {
  plan?: Plan;
  disabled?: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <form className="form-grid" onSubmit={onSubmit}>
      {!plan ? (
        <label>
          {copy.planKey}
          <input name="key" required pattern="[a-z0-9_]+" />
        </label>
      ) : null}
      <label>
        {copy.planName}
        <input name="name" required defaultValue={plan?.name} disabled={disabled} />
      </label>
      {!plan ? (
        <label>
          {copy.planTier}
          <select name="tier" defaultValue="retailer">
            <option value="retailer">Retailer</option>
            <option value="distributor">Distributor</option>
            <option value="master_distributor">Master distributor</option>
          </select>
        </label>
      ) : null}
      <label>
        {copy.minimumPricePaise}
        <input
          name="priceMinPaise"
          type="number"
          min="0"
          step="1"
          required
          defaultValue={plan?.priceMinPaise ?? 0}
          disabled={disabled}
        />
      </label>
      <label>
        {copy.maximumPricePaise}
        <input
          name="priceMaxPaise"
          type="number"
          min="0"
          step="1"
          required
          defaultValue={plan?.priceMaxPaise ?? 0}
          disabled={disabled}
        />
      </label>
      <label>
        {copy.idQuota}
        <input
          name="idQuota"
          type="number"
          min="0"
          step="1"
          defaultValue={plan?.idQuota ?? ''}
          placeholder={copy.unlimitedPlaceholder}
          disabled={disabled}
        />
      </label>
      <label>
        {copy.gstRateBasisPoints}
        <input
          name="gstRateBp"
          type="number"
          min="0"
          max="100000"
          step="1"
          required
          defaultValue={plan?.gstRateBp ?? 0}
          disabled={disabled}
        />
      </label>
      <button className="button" disabled={disabled}>
        {plan ? copy.savePlan : copy.createDraftPlan}
      </button>
    </form>
  );
}
