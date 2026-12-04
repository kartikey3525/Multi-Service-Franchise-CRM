import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../../lib/api';
import messages from '../../messages/en.json';
import { ServiceFormRenderer } from '../../components/ServiceFormRenderer';
import type { ServiceFormSchema } from '@crm/shared';

const copy = messages.adminArea.formBuilder;
const kinds = [
  'text',
  'number',
  'date',
  'select',
  'multi_select',
  'checkbox',
  'textarea',
  'address',
  'file',
  'repeatable_group',
] as const;
type Kind = (typeof kinds)[number];
type Field = {
  id: string;
  type: Kind;
  label: string;
  required: boolean;
  min: string;
  max: string;
  pattern: string;
  options: string;
  visibleField: string;
  visibleEquals: string;
};
type Service = {
  id: string;
  name: string;
  key: string;
  active: boolean;
  needsReview: boolean;
  archivedAt?: string | null;
};
type Version = {
  id: string;
  version: number;
  published: boolean;
  publishedAt: string | null;
  schema: { sections: Array<{ title: string; fields: unknown[] }> };
};
const emptyField = (n: number, section = 1): Field => ({
  id: `field_${section}_${n}`,
  type: 'text',
  label: '',
  required: false,
  min: '',
  max: '',
  pattern: '',
  options: '',
  visibleField: '',
  visibleEquals: '',
});

type FormSection = { id: string; title: string; fields: Field[] };
function serializeFields(fields: Field[]) {
  return fields
    .filter((field) => field.label.trim())
    .map((field) => {
      const validation: Record<string, number | string> = {};
      if (field.min !== '') validation.min = Number(field.min);
      if (field.max !== '') validation.max = Number(field.max);
      if (field.pattern) validation.pattern = field.pattern;
      const value: Record<string, unknown> = {
        id: field.id,
        type: field.type,
        label: field.label.trim(),
        required: field.required,
      };
      if (Object.keys(validation).length) value.validation = validation;
      if (field.type === 'select' || field.type === 'multi_select')
        value.options = field.options
          .split('\n')
          .map((item) => item.trim())
          .filter(Boolean);
      if (field.type === 'repeatable_group') {
        value.minItems = Number(field.min || 0);
        value.maxItems = Number(field.max || 10);
        value.fields = [
          { id: `${field.id}_entry`, type: 'text', label: copy.repeatableEntry, required: false },
        ];
        delete value.validation;
      }
      if (field.visibleField.trim())
        value.visibleWhen = {
          fieldId: field.visibleField.trim(),
          equals: field.visibleEquals === 'true' ? true : field.visibleEquals,
        };
      return value;
    });
}

export function AdminFormBuilderPage() {
  const [services, setServices] = useState<Service[]>([]);
  const [selected, setSelected] = useState('');
  const [versions, setVersions] = useState<Version[]>([]);
  const [title, setTitle] = useState(copy.defaultSection);
  const [fields, setFields] = useState<Field[]>([emptyField(1)]);
  const [savedSections, setSavedSections] = useState<FormSection[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadServices() {
    const result = await apiRequest<{ items: Service[] }>('/admin/services');
    const drafts = result.items.filter((service) => !service.archivedAt);
    setServices(drafts);
    if (!selected && drafts[0]) setSelected(drafts[0].id);
  }
  async function loadVersions(id: string) {
    if (!id) return setVersions([]);
    const result = await apiRequest<{ items: Version[] }>(`/admin/services/${id}/forms`);
    setVersions(result.items);
  }
  useEffect(() => {
    void loadServices().catch(() => setError(copy.loadFailed));
  }, []);
  useEffect(() => {
    void loadVersions(selected).catch(() => setError(copy.loadFailed));
  }, [selected]);

  const schema = useMemo<ServiceFormSchema>(
    () =>
      ({
        sections: [
          ...savedSections,
          { id: `section_${savedSections.length + 1}`, title, fields },
        ].map((section) => ({
          id: section.id,
          title: section.title,
          fields: serializeFields(section.fields),
        })),
      }) as unknown as ServiceFormSchema,
    [fields, savedSections, title],
  );

  function addSection() {
    if (!fields.some((field) => field.label.trim())) return;
    setSavedSections((current) => [
      ...current,
      { id: `section_${current.length + 1}`, title, fields },
    ]);
    setTitle(copy.nextSection);
    setFields([emptyField(1, savedSections.length + 2)]);
  }

  function updateField(index: number, patch: Partial<Field>) {
    setFields((current) =>
      current.map((field, i) => (i === index ? { ...field, ...patch } : field)),
    );
  }
  async function save(published: boolean) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/admin/services/${selected}/forms`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ schema, published }),
      });
      setNotice(published ? copy.published : copy.draftSaved);
      await loadVersions(selected);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : copy.saveFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="admin-content form-builder form-builder-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">{copy.eyebrow}</p>
          <h1>{copy.title}</h1>
          <p>{copy.description}</p>
        </div>
        <a className="button button--quiet" href="/admin/catalogue">
          {copy.back}
        </a>
      </header>
      <aside className="catalogue-review-banner">
        <strong>{copy.reviewTitle}</strong>
        <span>{copy.reviewDescription}</span>
      </aside>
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
      <section className="form-builder-toolbar user-card">
        <label>
          {copy.service}
          <select value={selected} onChange={(event) => setSelected(event.target.value)}>
            {services.map((service) => (
              <option key={service.id} value={service.id}>
                {service.name} · {service.key}
              </option>
            ))}
          </select>
        </label>
        <label>
          {copy.section}
          <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} />
        </label>
      </section>
      {!services.length ? (
        <section className="form-builder-no-services" role="status">
          <strong>{copy.noServicesTitle}</strong>
          <p>{copy.noServicesDescription}</p>
          <a className="button button--quiet" href="/admin/catalogue">
            {copy.back}
          </a>
        </section>
      ) : null}
      <div className="form-builder-layout">
        <section className="user-card form-builder-fields">
          <header>
            <div>
              <p className="eyebrow">{copy.design}</p>
              <h2>{copy.fields}</h2>
            </div>
            <button
              className="button button--quiet"
              type="button"
              onClick={() =>
                setFields((current) => [
                  ...current,
                  emptyField(current.length + 1, savedSections.length + 1),
                ])
              }
            >
              {copy.addField}
            </button>
            <button className="button button--quiet" type="button" onClick={addSection}>
              {copy.addSection}
            </button>
          </header>
          {savedSections.length > 0 && (
            <p className="form-builder-section-count">
              {copy.sectionsConfigured}: {savedSections.length}
            </p>
          )}
          {fields.map((field, index) => (
            <article className="form-builder-field" key={index}>
              <div className="form-field-grid">
                <label>
                  {copy.fieldLabel}
                  <input
                    value={field.label}
                    onChange={(event) => updateField(index, { label: event.target.value })}
                    placeholder={copy.labelPlaceholder}
                    maxLength={160}
                  />
                </label>
                <label>
                  {copy.fieldType}
                  <select
                    value={field.type}
                    onChange={(event) => updateField(index, { type: event.target.value as Kind })}
                  >
                    {kinds.map((kind) => (
                      <option key={kind} value={kind}>
                        {copy.types[kind]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {copy.fieldId}
                  <input
                    value={field.id}
                    onChange={(event) =>
                      updateField(index, {
                        id: event.target.value.toLowerCase().replace(/[^a-z0-9_]/gu, '_'),
                      })
                    }
                  />
                </label>
                <label className="form-builder-check">
                  <input
                    type="checkbox"
                    checked={field.required}
                    onChange={(event) => updateField(index, { required: event.target.checked })}
                  />
                  {copy.required}
                </label>
              </div>
              {['select', 'multi_select'].includes(field.type) && (
                <label>
                  {copy.choices}
                  <textarea
                    value={field.options}
                    onChange={(event) => updateField(index, { options: event.target.value })}
                    placeholder={copy.choicePlaceholder}
                  />
                </label>
              )}
              {['text', 'number', 'textarea'].includes(field.type) && (
                <div className="form-field-grid">
                  <label>
                    {copy.minimum}
                    <input
                      type="number"
                      value={field.min}
                      onChange={(event) => updateField(index, { min: event.target.value })}
                    />
                  </label>
                  <label>
                    {copy.maximum}
                    <input
                      type="number"
                      value={field.max}
                      onChange={(event) => updateField(index, { max: event.target.value })}
                    />
                  </label>
                  <label>
                    {copy.pattern}
                    <input
                      value={field.pattern}
                      onChange={(event) => updateField(index, { pattern: event.target.value })}
                    />
                  </label>
                </div>
              )}
              {field.type === 'repeatable_group' && (
                <div className="form-field-grid">
                  <label>
                    {copy.minimumItems}
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={field.min}
                      onChange={(event) => updateField(index, { min: event.target.value })}
                    />
                  </label>
                  <label>
                    {copy.maximumItems}
                    <input
                      type="number"
                      min="1"
                      max="100"
                      value={field.max || '10'}
                      onChange={(event) => updateField(index, { max: event.target.value })}
                    />
                  </label>
                  <small>{copy.repeatableHelp}</small>
                </div>
              )}
              <div className="form-field-grid">
                <label>
                  {copy.showWhenField}
                  <select
                    value={field.visibleField}
                    onChange={(event) => updateField(index, { visibleField: event.target.value })}
                  >
                    <option value="">{copy.alwaysVisible}</option>
                    {fields
                      .filter((other, otherIndex) => otherIndex !== index)
                      .map((other) => (
                        <option key={other.id} value={other.id}>
                          {other.label || other.id}
                        </option>
                      ))}
                  </select>
                </label>
                {field.visibleField && (
                  <label>
                    {copy.matchesValue}
                    <input
                      value={field.visibleEquals}
                      onChange={(event) =>
                        updateField(index, { visibleEquals: event.target.value })
                      }
                    />
                  </label>
                )}
              </div>
              {fields.length > 1 && (
                <button
                  type="button"
                  className="catalogue-link-button"
                  onClick={() => setFields((current) => current.filter((_, i) => i !== index))}
                >
                  {copy.removeField}
                </button>
              )}
            </article>
          ))}
          <div className="form-builder-actions">
            <button
              className="button button--quiet"
              disabled={busy || !selected}
              onClick={() => void save(false)}
            >
              {copy.saveDraft}
            </button>
            <button
              className="button button--primary"
              disabled={busy || !selected}
              onClick={() => void save(true)}
            >
              {copy.publishVersion}
            </button>
          </div>
        </section>
        <aside className="user-card form-builder-preview">
          <p className="eyebrow">{copy.preview}</p>
          <h2>{title || copy.defaultSection}</h2>
          {fields.some((field) => field.label.trim()) ? (
            <ServiceFormRenderer schema={schema} />
          ) : (
            <p>{copy.emptyPreview}</p>
          )}
        </aside>
      </div>
      <section
        className="user-card form-version-history"
        aria-labelledby="form-version-history-title"
      >
        <header>
          <div>
            <p className="eyebrow">{copy.history}</p>
            <h2 id="form-version-history-title">{copy.versions}</h2>
          </div>
          <span>{versions.length}</span>
        </header>
        {versions.map((version) => (
          <article key={version.id}>
            <strong>v{version.version}</strong>
            <span>{version.published ? copy.publishedBadge : copy.draftBadge}</span>
            <small>
              {version.publishedAt
                ? new Date(version.publishedAt).toLocaleString()
                : copy.immutableVersion}
            </small>
          </article>
        ))}
      </section>
    </main>
  );
}
