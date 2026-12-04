import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../../lib/api';
import messages from '../../messages/en.json';
import hindiMessages from '../../messages/hi.json';
type Rule = {
  id: string;
  scope: string;
  serviceId?: string;
  categoryId?: string;
  planId?: string;
  tier?: string;
  type: 'flat' | 'percent';
  value: number;
  uplineLevel: number;
  priority: number;
  active: false;
  validFrom: string | null;
  validTo: string | null;
};
type Preview = {
  payable: false;
  servicePricePaise: number;
  asOf: string;
  levels: {
    level: number;
    candidates: {
      ruleId: string;
      type: string;
      value: number;
      estimatedPaise: number;
      active: false;
    }[];
  }[];
};
type PayoutTermsDraft = {
  minimumPayoutPaise: number | null;
  tdsPercentBps: number | null;
  tdsThresholdPaise: number | null;
};

export function AdminCommissionRulesPage() {
  const [language, setLanguage] = useState<'en' | 'hi'>('en');
  const copy =
    language === 'hi' ? hindiMessages.commissionAdmin : messages.adminArea.commissionRules;
  const [rules, setRules] = useState<Rule[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [editingRule, setEditingRule] = useState<Rule | null>(null);
  const [payoutTerms, setPayoutTerms] = useState<PayoutTermsDraft>({
    minimumPayoutPaise: null,
    tdsPercentBps: null,
    tdsThresholdPaise: null,
  });
  const [payoutBusy, setPayoutBusy] = useState(false);
  const [payoutMessage, setPayoutMessage] = useState('');
  async function load() {
    setLoading(true);
    try {
      setRules((await apiRequest<{ items: Rule[] }>('/admin/commission-rules')).items);
      setError('');
    } catch {
      setError(copy.loadFailed);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
    void apiRequest<PayoutTermsDraft>('/admin/commission-payout-settings')
      .then(setPayoutTerms)
      .catch(() => setError(copy.settingsLoadFailed));
  }, []);

  async function savePayoutTerms(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (name: string) => {
      const raw = String(data.get(name) ?? '').trim();
      return raw === '' ? null : Number(raw);
    };
    setPayoutBusy(true);
    setError('');
    setPayoutMessage('');
    try {
      const result = await apiRequest<PayoutTermsDraft>('/admin/commission-payout-settings', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          minimumPayoutPaise: value('minimumPayoutPaise'),
          tdsPercentBps: value('tdsPercentBps'),
          tdsThresholdPaise: value('tdsThresholdPaise'),
        }),
      });
      setPayoutTerms(result);
      setPayoutMessage(copy.settingsSaved);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.settingsSaveFailed);
    } finally {
      setPayoutBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const data = new FormData(formElement);
    const scope = String(data.get('scope'));
    const selectorKey =
      scope === 'service'
        ? 'serviceId'
        : scope === 'category'
          ? 'categoryId'
          : scope === 'plan'
            ? 'planId'
            : 'tier';
    const selectorValue = String(data.get('selector') ?? '');
    const body: Record<string, unknown> = {
      scope,
      [selectorKey]: selectorValue,
      type: String(data.get('type')),
      value: Number(data.get('value')),
      uplineLevel: Number(data.get('uplineLevel')),
      priority: Number(data.get('priority')),
    };
    const validFrom = String(data.get('validFrom') ?? '');
    const validTo = String(data.get('validTo') ?? '');
    if (validFrom) body.validFrom = new Date(validFrom).toISOString();
    if (validTo) body.validTo = new Date(validTo).toISOString();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(
        editingRule ? `/admin/commission-rules/${editingRule.id}` : '/admin/commission-rules',
        {
          method: editingRule ? 'PATCH' : 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
      );
      setNotice(copy.saved);
      formElement.reset();
      setEditingRule(null);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.saveFailed);
    } finally {
      setBusy(false);
    }
  }

  async function runPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const body: Record<string, unknown> = {
      servicePricePaise: Number(data.get('samplePrice')),
      tier: String(data.get('tier')),
    };
    const asOf = String(data.get('asOf') ?? '').trim();
    if (asOf) body.asOf = new Date(`${asOf}T00:00:00.000Z`).toISOString();
    for (const key of ['serviceId', 'categoryId', 'planId']) {
      const value = String(data.get(key) ?? '').trim();
      if (value) body[key] = value;
    }
    setError('');
    setPreview(null);
    try {
      setPreview(
        await apiRequest<Preview>('/admin/commission-rules/preview', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.previewFailed);
    }
  }

  return (
    <main className="admin-content commission-admin">
      <header className="page-heading">
        <div>
          <p className="eyebrow">{copy.eyebrow}</p>
          <h1>{copy.title}</h1>
          <p>{copy.description}</p>
        </div>
        <div className="commission-actions">
          <button
            className="button button--quiet"
            onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
          >
            {copy.language}
          </button>
          <button className="button button--quiet" onClick={() => void load()}>
            {language === 'hi' ? copy.refresh : messages.adminArea.refresh}
          </button>
        </div>
      </header>
      <section className="commission-gate" role="note">
        <strong>{copy.gateTitle}</strong>
        <p>{copy.gateDescription}</p>
      </section>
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
      <div className="commission-grid">
        <section className="user-card">
          <h2>{editingRule ? copy.editDraft : copy.newDraft}</h2>
          <p className="muted-copy">{copy.draftOnly}</p>
          <form
            className="form-grid"
            key={editingRule?.id ?? 'new'}
            onSubmit={(event) => void save(event)}
          >
            <label>
              {copy.scope}
              <select name="scope" defaultValue={editingRule?.scope ?? 'service'}>
                <option value="service">{copy.service}</option>
                <option value="category">{copy.category}</option>
                <option value="plan">{copy.plan}</option>
                <option value="tier">{copy.tier}</option>
              </select>
            </label>
            <label>
              {copy.selector}
              <input
                name="selector"
                required
                placeholder={copy.selectorPlaceholder}
                defaultValue={
                  editingRule?.tier ??
                  editingRule?.serviceId ??
                  editingRule?.categoryId ??
                  editingRule?.planId ??
                  ''
                }
              />
            </label>
            <label>
              {copy.type}
              <select name="type" defaultValue={editingRule?.type ?? 'flat'}>
                <option value="flat">{copy.flat}</option>
                <option value="percent">{copy.percent}</option>
              </select>
            </label>
            <label>
              {copy.value}
              <input
                name="value"
                type="number"
                min="0"
                step="1"
                required
                defaultValue={editingRule?.value ?? ''}
              />
            </label>
            <label>
              {copy.level}
              <input
                name="uplineLevel"
                type="number"
                min="0"
                max="20"
                step="1"
                defaultValue={editingRule?.uplineLevel ?? 0}
                required
              />
            </label>
            <label>
              {copy.priority}
              <input
                name="priority"
                type="number"
                step="1"
                defaultValue={editingRule?.priority ?? 0}
                required
              />
            </label>
            <label>
              {copy.validFrom}
              <input
                name="validFrom"
                type="date"
                defaultValue={editingRule?.validFrom?.slice(0, 10) ?? ''}
              />
            </label>
            <label>
              {copy.validTo}
              <input
                name="validTo"
                type="date"
                defaultValue={editingRule?.validTo?.slice(0, 10) ?? ''}
              />
            </label>
            <button className="button" disabled={busy}>
              {busy ? copy.saving : editingRule ? copy.updateDraft : copy.saveDraft}
            </button>
            {editingRule && (
              <button
                className="button button--quiet"
                type="button"
                onClick={() => setEditingRule(null)}
              >
                {copy.cancelEdit}
              </button>
            )}
          </form>
        </section>
        <section className="user-card">
          <h2>{copy.previewTitle}</h2>
          <p className="muted-copy">{copy.previewDescription}</p>
          <form className="form-grid" onSubmit={(event) => void runPreview(event)}>
            <label>
              {copy.samplePrice}
              <input name="samplePrice" type="number" min="0" step="1" required defaultValue="" />
            </label>
            <label>
              {copy.previewTier}
              <select name="tier">
                <option value="retailer">{copy.retailer}</option>
                <option value="distributor">{copy.distributor}</option>
                <option value="master_distributor">{copy.masterDistributor}</option>
              </select>
            </label>
            <label>
              {copy.asOf}
              <input name="asOf" type="date" />
            </label>
            <label>
              {copy.serviceId}
              <input name="serviceId" />
            </label>
            <label>
              {copy.categoryId}
              <input name="categoryId" />
            </label>
            <label>
              {copy.planId}
              <input name="planId" />
            </label>
            <button className="button button--quiet">{copy.preview}</button>
          </form>
          {preview && (
            <div className="commission-preview" aria-live="polite">
              <strong>{copy.previewNotPayable}</strong>
              <p>
                {copy.sampleBase}: {formatPaise(preview.servicePricePaise)}
              </p>
              {preview.levels.length ? (
                preview.levels.map((level) => (
                  <div key={level.level}>
                    <h3>
                      {copy.uplineLevel} {level.level}
                    </h3>
                    {level.candidates.map((candidate) => (
                      <p key={candidate.ruleId}>
                        {candidate.type === 'flat' ? copy.flat : copy.percent} · {candidate.value} ·{' '}
                        {formatPaise(candidate.estimatedPaise)} · {copy.draftBadge}
                      </p>
                    ))}
                  </div>
                ))
              ) : (
                <p>{copy.noPreviewRules}</p>
              )}
            </div>
          )}
        </section>
      </div>
      <section className="user-card commission-payout-settings">
        <div className="commission-section-heading">
          <div>
            <h2>{copy.settingsTitle}</h2>
            <p>{copy.settingsDescription}</p>
          </div>
          <span className="status status--pending_payment">{copy.draftBadge}</span>
        </div>
        <p className="commission-gate__note">{copy.settingsOwnerNote}</p>
        {payoutMessage ? (
          <p role="status" className="form-notice">
            {payoutMessage}
          </p>
        ) : null}
        <form
          className="form-grid commission-payout-settings__form"
          onSubmit={(event) => void savePayoutTerms(event)}
        >
          <label>
            {copy.minimumPayoutPaise}
            <input
              name="minimumPayoutPaise"
              type="number"
              min="1"
              step="1"
              value={payoutTerms.minimumPayoutPaise ?? ''}
              onChange={(event) =>
                setPayoutTerms({
                  ...payoutTerms,
                  minimumPayoutPaise: event.target.value === '' ? null : Number(event.target.value),
                })
              }
            />
          </label>
          <label>
            {copy.tdsPercentBps}
            <input
              name="tdsPercentBps"
              type="number"
              min="0"
              max="10000"
              step="1"
              value={payoutTerms.tdsPercentBps ?? ''}
              onChange={(event) =>
                setPayoutTerms({
                  ...payoutTerms,
                  tdsPercentBps: event.target.value === '' ? null : Number(event.target.value),
                })
              }
            />
          </label>
          <label>
            {copy.tdsThresholdPaise}
            <input
              name="tdsThresholdPaise"
              type="number"
              min="0"
              step="1"
              value={payoutTerms.tdsThresholdPaise ?? ''}
              onChange={(event) =>
                setPayoutTerms({
                  ...payoutTerms,
                  tdsThresholdPaise: event.target.value === '' ? null : Number(event.target.value),
                })
              }
            />
          </label>
          <button className="button" disabled={payoutBusy}>
            {payoutBusy ? copy.saving : copy.saveSettingsDraft}
          </button>
        </form>
      </section>
      <section className="user-card commission-rule-list">
        <h2>{copy.savedRules}</h2>
        {loading ? (
          <p role="status">{copy.loading}</p>
        ) : rules.length === 0 ? (
          <div className="commission-empty">
            <strong>{copy.emptyTitle}</strong>
            <p>{copy.emptyDescription}</p>
          </div>
        ) : (
          rules.map((rule) => (
            <article key={rule.id}>
              <div>
                <strong>
                  {rule.scope} · {rule.type}
                </strong>
                <span>
                  {rule.tier ?? rule.serviceId ?? rule.categoryId ?? rule.planId} ·{' '}
                  {copy.uplineLevel} {rule.uplineLevel}
                </span>
              </div>
              <span className="status status--pending_payment">{copy.draftBadge}</span>
              <b>{rule.value}</b>
              <button
                className="button button--quiet"
                type="button"
                onClick={() => setEditingRule(rule)}
              >
                {copy.editDraft}
              </button>
            </article>
          ))
        )}
      </section>
    </main>
  );
}

function formatPaise(paise: number) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
}
