import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../../lib/api';
import messages from '../../messages/en.json';

const copy = messages.adminArea;
type Category = { id: string; key: string; name: string; sortOrder: number; active: boolean };
type Plan = { id: string; key: string; name: string; active: boolean; needsReview: boolean };
type Service = {
  id: string;
  categoryId: string;
  key: string;
  name: string;
  description: string;
  pricePaise: number;
  gstRateBp: number;
  tatHours: number;
  deliverables: string[];
  allowedPlanIds: string[];
  active: boolean;
  needsReview: boolean;
  archivedAt: string | null;
};
type ReleasePreview = {
  releaseHash: string;
  files: number;
  services: number;
  diff: { baseHash: string | null; added: string[]; changed: string[]; removed: string[] };
};
type ReleaseHistoryItem = {
  id: string;
  contentHash: string;
  categoryCount: number;
  serviceCount: number;
  added: string[];
  changed: string[];
  removed: string[];
  services: { key: string; status: 'imported' | 'review-required' | 'approved' | 'active' }[];
  createdAt: string;
};
type ReviewReportItem = {
  id: string;
  key: string;
  name: string;
  status: 'review-required' | 'active';
  needsReview: boolean;
  orderable: boolean;
  placeholders: {
    price: boolean;
    turnaround: boolean;
    documentList: boolean;
    deliverables: boolean;
  };
};

export function AdminCataloguePage() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [editing, setEditing] = useState<Service | null>(null);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<string | null>(null);
  const [releaseFiles, setReleaseFiles] = useState<{ fileName: string; source: string }[]>([]);
  const [releasePreview, setReleasePreview] = useState<ReleasePreview | null>(null);
  const [releaseHistory, setReleaseHistory] = useState<ReleaseHistoryItem[]>([]);
  const [reviewReport, setReviewReport] = useState<ReviewReportItem[]>([]);
  const [releaseConfirmed, setReleaseConfirmed] = useState(false);

  async function load() {
    const [categoryResponse, serviceResponse, releaseResponse, reviewResponse] = await Promise.all([
      apiRequest<{ items: Category[] }>('/admin/categories'),
      apiRequest<{ items: Service[]; categories: Category[]; plans: Plan[] }>('/admin/services'),
      apiRequest<{ items: ReleaseHistoryItem[] }>('/admin/catalogue/releases'),
      apiRequest<{ items: ReviewReportItem[] }>('/admin/catalogue/review-report'),
    ]);
    setCategories(categoryResponse.items);
    setServices(serviceResponse.items);
    setPlans(serviceResponse.plans);
    setReleaseHistory(releaseResponse.items);
    setReviewReport(reviewResponse.items);
  }
  useEffect(() => {
    void load().catch(() => setError(copy.catalogueLoadFailed));
  }, []);

  async function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(
        editingCategory ? `/admin/categories/${editingCategory.id}` : '/admin/categories',
        {
          method: editingCategory ? 'PATCH' : 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            key: String(form.get('key')),
            name: String(form.get('name')),
            sortOrder: Number(form.get('sortOrder')),
          }),
        },
      );
      formElement.reset();
      setEditingCategory(null);
      setNotice(copy.categorySaved);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.catalogueSaveFailed);
    } finally {
      setBusy(false);
    }
  }

  async function toggleCategory(category: Category) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/admin/categories/${category.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ active: !category.active }),
      });
      setNotice(category.active ? copy.categoryDisabled : copy.categoryEnabled);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.catalogueSaveFailed);
    } finally {
      setBusy(false);
    }
  }

  async function saveService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const value = {
        key: String(form.get('key')),
        categoryId: String(form.get('categoryId')),
        name: String(form.get('name')),
        description: String(form.get('description')),
        pricePaise: Number(form.get('pricePaise')),
        gstRateBp: Number(form.get('gstRateBp')),
        tatHours: Number(form.get('tatHours')),
        allowedPlanIds: form.getAll('allowedPlanIds').map(String),
      };
      await apiRequest(editing ? `/admin/services/${editing.id}` : '/admin/services', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(value),
      });
      setEditing(null);
      setNotice(copy.serviceSaved);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.catalogueSaveFailed);
    } finally {
      setBusy(false);
    }
  }

  async function archiveService(service: Service) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/admin/services/${service.id}/archive`, { method: 'POST' });
      setNotice(copy.serviceArchived);
      if (editing?.id === service.id) setEditing(null);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.catalogueSaveFailed);
    } finally {
      setBusy(false);
    }
  }

  async function readReleaseFiles(files: FileList | null) {
    setReleasePreview(null);
    setReleaseConfirmed(false);
    setError('');
    if (!files?.length) {
      setReleaseFiles([]);
      return;
    }
    try {
      const selected = Array.from(files);
      const totalBytes = selected.reduce((total, file) => total + file.size, 0);
      if (selected.length > 100 || totalBytes > 4_000_000)
        throw new Error(copy.releaseFilesTooLarge);
      setReleaseFiles(
        await Promise.all(
          selected.map(async (file) => ({ fileName: file.name, source: await file.text() })),
        ),
      );
    } catch (caught) {
      setReleaseFiles([]);
      setError(caught instanceof Error ? caught.message : copy.releasePreviewFailed);
    }
  }

  async function previewCatalogueRelease() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await apiRequest<ReleasePreview>('/admin/catalogue/releases/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ files: releaseFiles }),
      });
      setReleasePreview(result);
      setReleaseConfirmed(false);
      setNotice(copy.releasePreviewReady);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.releasePreviewFailed);
    } finally {
      setBusy(false);
    }
  }

  async function applyCatalogueRelease() {
    if (!releasePreview || !releaseConfirmed) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest('/admin/catalogue/releases/apply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          files: releaseFiles,
          expectedReleaseHash: releasePreview.releaseHash,
          expectedBaseHash: releasePreview.diff.baseHash,
        }),
      });
      setNotice(copy.releaseApplied);
      setReleasePreview(null);
      setReleaseFiles([]);
      setReleaseConfirmed(false);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.releaseApplyFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="admin-content catalogue-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">{copy.catalogueEyebrow}</p>
          <h1>{copy.catalogueTitle}</h1>
          <p>{copy.catalogueDescription}</p>
        </div>
        <div className="page-heading-actions">
          <a className="button button--quiet" href="/admin/forms">
            {copy.formBuilderLink}
          </a>
          <button className="button button--quiet" type="button" onClick={() => void load()}>
            {copy.refresh}
          </button>
        </div>
      </header>
      <aside className="catalogue-review-banner" role="note">
        <strong>{copy.catalogueReviewTitle}</strong>
        <span>{copy.catalogueReviewDescription}</span>
      </aside>
      <section
        className="user-card catalogue-release-card"
        aria-labelledby="catalogue-release-title"
      >
        <div className="catalogue-section-heading">
          <div>
            <p className="eyebrow">{copy.releaseEyebrow}</p>
            <h2 id="catalogue-release-title">{copy.releaseTitle}</h2>
          </div>
          <span>{releaseHistory.length}</span>
        </div>
        <p>{copy.releaseDescription}</p>
        <div className="catalogue-release-controls">
          <label>
            {copy.releaseFilesLabel}
            <input
              type="file"
              accept=".yaml,.yml,application/yaml,text/yaml"
              multiple
              onChange={(event) => void readReleaseFiles(event.currentTarget.files)}
              aria-describedby="catalogue-release-help"
            />
          </label>
          <p id="catalogue-release-help">{copy.releaseHelp}</p>
          <button
            className="button"
            type="button"
            disabled={busy || !releaseFiles.length}
            onClick={() => void previewCatalogueRelease()}
          >
            {busy ? copy.working : copy.previewRelease}
          </button>
        </div>
        {releasePreview ? (
          <div className="catalogue-release-preview" aria-live="polite">
            <h3>{copy.releaseDiffTitle}</h3>
            <p>
              {copy.releasePreviewSummary
                .replace('{files}', String(releasePreview.files))
                .replace('{services}', String(releasePreview.services))}
            </p>
            <code>{releasePreview.releaseHash}</code>
            <dl>
              <div>
                <dt>{copy.releaseAdded}</dt>
                <dd>
                  {releasePreview.diff.added.length
                    ? releasePreview.diff.added.join(', ')
                    : copy.none}
                </dd>
              </div>
              <div>
                <dt>{copy.releaseChanged}</dt>
                <dd>
                  {releasePreview.diff.changed.length
                    ? releasePreview.diff.changed.join(', ')
                    : copy.none}
                </dd>
              </div>
              <div>
                <dt>{copy.releaseRemoved}</dt>
                <dd>
                  {releasePreview.diff.removed.length
                    ? releasePreview.diff.removed.join(', ')
                    : copy.none}
                </dd>
              </div>
            </dl>
            <label className="catalogue-release-confirm">
              <input
                type="checkbox"
                checked={releaseConfirmed}
                onChange={(event) => setReleaseConfirmed(event.currentTarget.checked)}
              />
              <span>{copy.releaseConfirm}</span>
            </label>
            <button
              className="button"
              type="button"
              disabled={busy || !releaseConfirmed}
              onClick={() => void applyCatalogueRelease()}
            >
              {busy ? copy.working : copy.applyRelease}
            </button>
          </div>
        ) : null}
        <div className="catalogue-release-history">
          <h3>{copy.releaseHistoryTitle}</h3>
          {releaseHistory.length ? (
            releaseHistory.map((release) => (
              <article key={release.id} className="catalogue-release-row">
                <div>
                  <strong>{new Date(release.createdAt).toLocaleString()}</strong>
                  <small>
                    {release.categoryCount} {copy.categories} · {release.serviceCount}{' '}
                    {copy.servicesCount}
                  </small>
                  <code>{release.contentHash.slice(0, 16)}…</code>
                </div>
                <ul aria-label={copy.releaseServiceStatus}>
                  {release.services.map((service) => (
                    <li key={service.key}>
                      <span>{service.key}</span>
                      <span className="catalogue-release-status">
                        {copy.releaseStatuses[service.status]}
                      </span>
                    </li>
                  ))}
                </ul>
              </article>
            ))
          ) : (
            <p className="empty-state">{copy.noReleases}</p>
          )}
        </div>
      </section>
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
      <div className="catalogue-admin-grid">
        <section className="user-card catalogue-category-card">
          <div className="catalogue-section-heading">
            <div>
              <p className="eyebrow">{copy.catalogueStepOne}</p>
              <h2>{copy.categoryHeading}</h2>
            </div>
            <span>{categories.length}</span>
          </div>
          <p>{copy.categoryDescription}</p>
          <form
            key={editingCategory?.id ?? 'new-category'}
            className="form-grid"
            onSubmit={(event) => void saveCategory(event)}
          >
            <label>
              {copy.categoryKey}
              <input name="key" required pattern="[a-z0-9_]+" defaultValue={editingCategory?.key} />
            </label>
            <label>
              {copy.categoryName}
              <input name="name" required defaultValue={editingCategory?.name} />
            </label>
            <label>
              {copy.categorySort}
              <input
                name="sortOrder"
                type="number"
                min="0"
                step="1"
                required
                defaultValue={editingCategory?.sortOrder}
              />
            </label>
            <div className="catalogue-form-actions">
              <button className="button" disabled={busy}>
                {editingCategory ? copy.saveCategory : copy.createCategory}
              </button>
              {editingCategory ? (
                <button
                  type="button"
                  className="button button--quiet"
                  onClick={() => setEditingCategory(null)}
                >
                  {copy.cancelEdit}
                </button>
              ) : null}
            </div>
          </form>
          <ul className="catalogue-category-list">
            {categories.map((category) => (
              <li key={category.id}>
                <span>
                  {category.name}
                  <small>{category.key}</small>
                </span>
                <div>
                  <button
                    type="button"
                    className="catalogue-link-button"
                    onClick={() => setEditingCategory(category)}
                  >
                    {copy.editCategory}
                  </button>
                  <button
                    type="button"
                    className="catalogue-link-button"
                    disabled={busy}
                    onClick={() => void toggleCategory(category)}
                  >
                    {category.active ? copy.disableCategory : copy.enableCategory}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
        <section className="user-card catalogue-service-card">
          <div className="catalogue-section-heading">
            <div>
              <p className="eyebrow">{copy.catalogueStepTwo}</p>
              <h2>{editing ? copy.editService : copy.createService}</h2>
            </div>
            <span>{services.length}</span>
          </div>
          <p>{copy.serviceDraftDescription}</p>
          <form
            key={editing?.id ?? 'new-service'}
            className="catalogue-service-form"
            onSubmit={(event) => void saveService(event)}
          >
            <label>
              {copy.serviceKey}
              <input name="key" required pattern="[a-z0-9_]+" defaultValue={editing?.key} />
            </label>
            <label>
              {copy.serviceName}
              <input name="name" required defaultValue={editing?.name} />
            </label>
            <label>
              {copy.serviceCategory}
              <select name="categoryId" required defaultValue={editing?.categoryId ?? ''}>
                <option value="" disabled>
                  {copy.selectCategory}
                </option>
                {categories
                  .filter((category) => category.active)
                  .map((category) => (
                    <option value={category.id} key={category.id}>
                      {category.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              {copy.serviceDescriptionLabel}
              <textarea name="description" rows={3} required defaultValue={editing?.description} />
            </label>
            <div className="catalogue-number-grid">
              <label>
                {copy.servicePricePaise}
                <input
                  name="pricePaise"
                  type="number"
                  inputMode="numeric"
                  min="0"
                  step="1"
                  required
                  defaultValue={editing?.pricePaise}
                />
              </label>
              <label>
                {copy.serviceGstBp}
                <input
                  name="gstRateBp"
                  type="number"
                  min="0"
                  max="100000"
                  step="1"
                  required
                  defaultValue={editing?.gstRateBp}
                />
              </label>
              <label>
                {copy.serviceTatHours}
                <input
                  name="tatHours"
                  type="number"
                  min="1"
                  step="1"
                  required
                  defaultValue={editing?.tatHours}
                />
              </label>
            </div>
            <fieldset className="catalogue-plan-list">
              <legend>{copy.planVisibility}</legend>
              {plans.length ? (
                plans.map((plan) => (
                  <label key={plan.id}>
                    <input
                      type="checkbox"
                      name="allowedPlanIds"
                      value={plan.id}
                      defaultChecked={editing?.allowedPlanIds.includes(plan.id)}
                    />
                    <span>
                      {plan.name}
                      <small>
                        {plan.needsReview
                          ? copy.draftNeedsReview
                          : plan.active
                            ? copy.activeLabel
                            : copy.inactiveLabel}
                      </small>
                    </span>
                  </label>
                ))
              ) : (
                <p>{copy.noPlansVisibility}</p>
              )}
            </fieldset>
            <div className="catalogue-form-actions">
              <button
                className="button"
                disabled={busy || !categories.some((category) => category.active)}
              >
                {busy ? copy.working : editing ? copy.saveService : copy.createService}
              </button>
              {editing ? (
                <button
                  className="button button--quiet"
                  type="button"
                  onClick={() => setEditing(null)}
                >
                  {copy.cancelEdit}
                </button>
              ) : null}
            </div>
          </form>
        </section>
      </div>
      <section className="catalogue-services-section">
        <div className="catalogue-section-heading">
          <div>
            <p className="eyebrow">{copy.catalogueOverview}</p>
            <h2>{copy.reviewReportHeading}</h2>
            <p>{copy.reviewReportDescription}</p>
          </div>
          <output aria-label={copy.reviewReportCount} aria-live="polite">
            {copy.reviewReportCount.replace('{{count}}', String(reviewReport.length))}
          </output>
        </div>
        {reviewReport.length ? (
          <ul className="catalogue-review-report">
            {reviewReport.map((item) => (
              <li key={item.id}>
                <div>
                  <strong>{item.name}</strong>
                  <span>{item.key}</span>
                </div>
                <span className="catalogue-review-status">{copy.draftNeedsReview}</span>
                <ul aria-label={copy.reviewPlaceholderFields}>
                  {item.placeholders.price ? <li>{copy.reviewPricePlaceholder}</li> : null}
                  {item.placeholders.turnaround ? (
                    <li>{copy.reviewTurnaroundPlaceholder}</li>
                  ) : null}
                  {item.placeholders.documentList ? (
                    <li>{copy.reviewDocumentsPlaceholder}</li>
                  ) : null}
                  {item.placeholders.deliverables ? (
                    <li>{copy.reviewDeliverablesPlaceholder}</li>
                  ) : null}
                </ul>
              </li>
            ))}
          </ul>
        ) : (
          <p className="catalogue-review-empty">{copy.reviewReportEmpty}</p>
        )}
      </section>
      <section className="catalogue-services-section">
        <div className="catalogue-section-heading">
          <div>
            <p className="eyebrow">{copy.catalogueOverview}</p>
            <h2>{copy.serviceListHeading}</h2>
          </div>
          <span>{services.length}</span>
        </div>
        {services.length ? (
          <div className="catalogue-service-grid">
            {services.map((service) => (
              <article className="catalogue-service-tile" key={service.id}>
                <header>
                  <div>
                    <span className="catalogue-service-key">{service.key}</span>
                    <h3>{service.name}</h3>
                  </div>
                  <span className="catalogue-review-status">
                    {service.needsReview ? copy.draftNeedsReview : copy.activeLabel}
                  </span>
                </header>
                <p>{service.description}</p>
                <dl>
                  <div>
                    <dt>{copy.servicePricePaise}</dt>
                    <dd>
                      {service.pricePaise.toLocaleString('en-IN')} {copy.paise}
                    </dd>
                  </div>
                  <div>
                    <dt>{copy.serviceGstBp}</dt>
                    <dd>{service.gstRateBp.toLocaleString('en-IN')}</dd>
                  </div>
                  <div>
                    <dt>{copy.serviceTatHours}</dt>
                    <dd>{service.tatHours}h</dd>
                  </div>
                  <div>
                    <dt>{copy.planVisibility}</dt>
                    <dd>{service.allowedPlanIds.length || copy.noPlansVisibility}</dd>
                  </div>
                </dl>
                <div className="catalogue-deliverables" aria-label={copy.deliverablesHeading}>
                  <h4>{copy.deliverablesHeading}</h4>
                  {service.deliverables.length ? (
                    <ul>
                      {service.deliverables.map((deliverable) => (
                        <li key={deliverable}>{deliverable}</li>
                      ))}
                    </ul>
                  ) : (
                    <p>{copy.deliverablesMissing}</p>
                  )}
                </div>
                <footer>
                  <button
                    className="button button--quiet"
                    type="button"
                    disabled={Boolean(service.archivedAt || busy)}
                    onClick={() => setEditing(service)}
                  >
                    {copy.editService}
                  </button>
                  <button
                    className="button button--quiet"
                    type="button"
                    disabled={Boolean(service.archivedAt || busy)}
                    onClick={() =>
                      setArchiveTarget(archiveTarget === service.id ? null : service.id)
                    }
                  >
                    {service.archivedAt ? copy.serviceArchived : copy.archiveService}
                  </button>
                </footer>
                {archiveTarget === service.id ? (
                  <aside
                    className="catalogue-archive-confirm"
                    role="group"
                    aria-label={copy.confirmArchive}
                  >
                    <p>{copy.confirmArchiveDescription}</p>
                    <button
                      className="button button--quiet"
                      type="button"
                      onClick={() => setArchiveTarget(null)}
                    >
                      {copy.cancelEdit}
                    </button>
                    <button
                      className="button button--danger"
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        void archiveService(service);
                        setArchiveTarget(null);
                      }}
                    >
                      {copy.confirmArchive}
                    </button>
                  </aside>
                ) : null}
              </article>
            ))}
          </div>
        ) : (
          <p className="empty-state">{copy.noCatalogueServices}</p>
        )}
      </section>
    </main>
  );
}
