import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ServiceFormSchema } from '@crm/shared';
import { Link } from 'react-router-dom';
import { ServiceFormRenderer } from '../../components/ServiceFormRenderer';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FormField,
  Input,
  Select,
  Skeleton,
  Stepper,
  Toast,
} from '../../components/ui';
import { apiRequest } from '../../lib/api';
import en from '../../messages/en.json';
import hi from '../../messages/hi.json';

type Requirement = Readonly<{ id: string; docType: string; required: boolean; helpText: string }>;
type ServiceOption = Readonly<{
  id: string;
  name: string;
  description: string;
  pricePaise: number;
  gstRateBp: number;
  gstPaise: number;
  totalPaise: number;
  tatHours: number;
  form: { version: number; schema: ServiceFormSchema };
  documents: Requirement[];
}>;
type Options = Readonly<{
  services: ServiceOption[];
  customers: Array<{ id: string; name: string; businessName: string | null }>;
}>;
type Draft = Readonly<{
  id: string;
  draftKey: string;
  customerId: string;
  serviceId: string;
  formVersion: number;
  formData: Record<string, unknown>;
  pricePaise: number;
  gstPaise: number;
  totalPaise: number;
  documents: Array<{ id: string; documentType: string; fileName: string; status: string }>;
}>;

const draftStorageKey = 'crm.order-draft.v1';

function createRequestKey() {
  if (typeof globalThis.crypto.randomUUID === 'function') return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function formatINR(paise: number, locale: 'en' | 'hi') {
  return new Intl.NumberFormat(locale === 'hi' ? 'hi-IN' : 'en-IN', {
    style: 'currency',
    currency: 'INR',
  }).format(paise / 100);
}

export function PartnerNewOrderPage() {
  const [locale, setLocale] = useState<'en' | 'hi'>('en');
  const t = locale === 'hi' ? hi.partnerOrderWizard : en.partnerOrderWizard;
  const [options, setOptions] = useState<Options | null>(null);
  const [selectedService, setSelectedService] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [formData, setFormData] = useState<Record<string, unknown>>({});
  const [draftKey, setDraftKey] = useState(() => localStorage.getItem(draftStorageKey) ?? '');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [step, setStep] = useState(0);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  const [error, setError] = useState('');
  const [fileBusy, setFileBusy] = useState('');
  const [fileError, setFileError] = useState('');
  const [submitState, setSubmitState] = useState<'idle' | 'closed' | 'error' | 'submitted'>('idle');
  const submitKey = useRef(createRequestKey());
  const saveSequence = useRef(0);
  const service = options?.services.find((item) => item.id === selectedService);

  useEffect(() => {
    document.title = `${t.title} — Franchise CRM`;
  }, [t.title]);

  useEffect(() => {
    let mounted = true;
    void apiRequest<Options>('/orders/drafts/options')
      .then(async (result) => {
        if (!mounted) return;
        setOptions(result);
        if (draftKey) {
          try {
            const saved = await apiRequest<Draft>(`/orders/drafts/${encodeURIComponent(draftKey)}`);
            if (mounted) {
              setDraft(saved);
              setSelectedService(saved.serviceId);
              setCustomerId(saved.customerId);
              setFormData(saved.formData);
            }
          } catch {
            if (mounted) {
              localStorage.removeItem(draftStorageKey);
              setDraftKey('');
            }
          }
        }
      })
      .catch((caught: unknown) => {
        if (mounted) setError(caught instanceof Error ? caught.message : t.loadFailed);
      });
    return () => {
      mounted = false;
    };
  }, [draftKey, t.loadFailed]);

  const save = useCallback(async () => {
    if (!selectedService || !customerId) return;
    const sequence = ++saveSequence.current;
    const key = draftKey || createRequestKey();
    if (!draftKey) {
      setDraftKey(key);
      localStorage.setItem(draftStorageKey, key);
    }
    setSaveState('saving');
    setError('');
    try {
      const value = await apiRequest<Draft>(
        draft ? `/orders/drafts/${encodeURIComponent(key)}` : '/orders/drafts',
        {
          method: draft ? 'PUT' : 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ draftKey: key, serviceId: selectedService, customerId, formData }),
        },
      );
      if (sequence === saveSequence.current) {
        setDraft(value);
        setSaveState('saved');
      }
    } catch (caught) {
      if (sequence === saveSequence.current) {
        setSaveState('failed');
        setError(caught instanceof Error ? caught.message : t.saveFailed);
      }
    }
  }, [customerId, draft, draftKey, formData, selectedService, t.saveFailed]);

  useEffect(() => {
    if (!selectedService || !customerId) return;
    const timer = window.setTimeout(() => {
      void save();
    }, 500);
    return () => window.clearTimeout(timer);
  }, [selectedService, customerId, formData, save]);

  const customer = useMemo(
    () => options?.customers.find((item) => item.id === customerId),
    [customerId, options],
  );

  async function uploadDocument(requirement: Requirement, file: File) {
    setFileError('');
    if (!draftKey || !draft) await save();
    const key = draftKey || localStorage.getItem(draftStorageKey) || '';
    if (
      !key ||
      file.size < 1 ||
      file.size > 10 * 1024 * 1024 ||
      !['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)
    ) {
      setFileError(t.fileInvalid);
      return;
    }
    setFileBusy(requirement.id);
    try {
      const upload = await apiRequest<{ id: string; url: string }>(
        `/orders/drafts/${encodeURIComponent(key)}/documents`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            documentType: requirement.docType,
            fileName: file.name,
            contentType: file.type,
            size: file.size,
          }),
        },
      );
      const response = await fetch(upload.url, {
        method: 'PUT',
        headers: { 'content-type': file.type },
        body: file,
      });
      if (!response.ok) throw new Error(t.fileUploadFailed);
      await apiRequest(
        `/orders/drafts/${encodeURIComponent(key)}/documents/${encodeURIComponent(upload.id)}/complete`,
        { method: 'POST' },
      );
      const refreshed = await apiRequest<Draft>(`/orders/drafts/${encodeURIComponent(key)}`);
      setDraft(refreshed);
    } catch (caught) {
      setFileError(caught instanceof Error ? caught.message : t.fileUploadFailed);
    } finally {
      setFileBusy('');
    }
  }

  async function submitDraft() {
    const key = draft?.draftKey || draftKey;
    if (!key) return;
    setSubmitState('idle');
    try {
      await apiRequest(`/orders/drafts/${encodeURIComponent(key)}/submit`, {
        method: 'POST',
        headers: { 'Idempotency-Key': submitKey.current },
      });
      setSubmitState('submitted');
    } catch (caught) {
      const errorCode = (caught as { code?: string }).code;
      setSubmitState(
        errorCode === 'ORDER_SUBMISSION_CLOSED' || errorCode === 'ORDER_SUBMISSION_UNAPPROVED'
          ? 'closed'
          : 'error',
      );
    }
  }

  if (!options && !error)
    return (
      <main className="order-wizard-page">
        <Skeleton lines={5} label={t.loading} />
      </main>
    );

  return (
    <main className="order-wizard-page" lang={locale === 'hi' ? 'hi' : 'en'}>
      <header className="order-wizard-heading">
        <div>
          <p className="eyebrow">{t.eyebrow}</p>
          <h1>{t.title}</h1>
          <p>{t.description}</p>
        </div>
        <div className="wizard-heading-actions">
          <label className="locale-control" htmlFor="wizard-locale">
            {t.language}
            <select
              id="wizard-locale"
              value={locale}
              onChange={(event) => setLocale(event.target.value as 'en' | 'hi')}
            >
              <option value="en">English</option>
              <option value="hi">हिन्दी</option>
            </select>
          </label>
          <Link className="ui-button ui-button--quiet" to="/partner/customers">
            {t.manageCustomers}
          </Link>
        </div>
      </header>
      {error && !options ? <Toast tone="error">{error}</Toast> : null}
      {options && options.services.length === 0 ? (
        <EmptyState
          title={t.noServicesTitle}
          description={t.noServicesDescription}
          action={
            <Link className="ui-button ui-button--quiet" to="/partner/profile">
              {t.backToWorkspace}
            </Link>
          }
        />
      ) : null}
      {options && options.services.length > 0 ? (
        <>
          <Card className="order-wizard-card">
            <div className="order-wizard-progress">
              <Stepper
                label={t.progress}
                steps={[t.stepService, t.stepCustomer, t.stepDetails, t.stepReview, t.stepSubmit]}
                current={step}
              />
              <div className="autosave-state" aria-live="polite">
                {saveState === 'saving'
                  ? t.saving
                  : saveState === 'saved'
                    ? t.saved
                    : saveState === 'failed'
                      ? t.saveFailed
                      : t.draftAutosave}
              </div>
            </div>
            {error ? (
              <Toast tone="error">
                {error}{' '}
                <Button tone="quiet" onClick={() => void save()}>
                  {t.retrySave}
                </Button>
              </Toast>
            ) : null}
            {step === 0 ? (
              <section className="wizard-step">
                <h2>{t.chooseService}</h2>
                <div className="wizard-service-grid">
                  {options.services.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      className={`wizard-service-choice ${selectedService === item.id ? 'is-selected' : ''}`}
                      onClick={() => {
                        setSelectedService(item.id);
                        setStep(1);
                      }}
                    >
                      <span className="wizard-service-top">
                        <Badge tone="success">{t.available}</Badge>
                        <span>
                          {item.tatHours} {t.hours}
                        </span>
                      </span>
                      <strong>{item.name}</strong>
                      <span>{item.description}</span>
                      <span className="wizard-service-price">
                        {formatINR(item.totalPaise, locale)}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
            {step === 1 ? (
              <section className="wizard-step">
                <h2>{t.chooseCustomer}</h2>
                <FormField id="draft-customer" label={t.customerLabel}>
                  <Select
                    id="draft-customer"
                    value={customerId}
                    onChange={(event) => setCustomerId(event.target.value)}
                  >
                    <option value="">{t.selectCustomer}</option>
                    {options.customers.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                        {item.businessName ? ` · ${item.businessName}` : ''}
                      </option>
                    ))}
                  </Select>
                </FormField>
                {options.customers.length === 0 ? (
                  <EmptyState
                    title={t.noCustomersTitle}
                    description={t.noCustomersDescription}
                    action={
                      <Link to="/partner/customers" className="ui-button ui-button--primary">
                        {t.addCustomer}
                      </Link>
                    }
                  />
                ) : null}
              </section>
            ) : null}
            {step === 2 && service ? (
              <section className="wizard-step">
                <h2>{t.details}</h2>
                <ServiceFormRenderer
                  schema={service.form.schema}
                  values={formData}
                  onChange={setFormData}
                  onFileSelected={(fieldId, file) => {
                    const requirement = service.documents.find(
                      (document) => document.docType === fieldId,
                    );
                    if (requirement) void uploadDocument(requirement, file);
                    else setFileError(t.noDocumentRequirement);
                  }}
                />
                {service.documents.length ? (
                  <section className="wizard-documents">
                    <h3>{t.documents}</h3>
                    <p>{t.privateUploadNote}</p>
                    {service.documents.map((requirement) => {
                      const uploaded = draft?.documents.find(
                        (document) =>
                          document.documentType === requirement.docType &&
                          document.status === 'uploaded',
                      );
                      return (
                        <div className="wizard-document-row" key={requirement.id}>
                          <div>
                            <strong>{requirement.docType.replaceAll('_', ' ')}</strong>
                            <p>{requirement.helpText}</p>
                          </div>
                          <div>
                            {uploaded ? (
                              <Badge tone="success">{t.uploaded}</Badge>
                            ) : (
                              <label className="ui-button ui-button--quiet">
                                {fileBusy === requirement.id ? t.uploading : t.attachDocument}
                                <Input
                                  className="wizard-file-input"
                                  type="file"
                                  accept="application/pdf,image/jpeg,image/png"
                                  disabled={!!fileBusy}
                                  onChange={(event) => {
                                    const file = event.currentTarget.files?.[0];
                                    if (file) void uploadDocument(requirement, file);
                                    event.currentTarget.value = '';
                                  }}
                                />
                              </label>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {fileError ? <Toast tone="error">{fileError}</Toast> : null}
                  </section>
                ) : null}
              </section>
            ) : null}
            {step === 3 && service ? (
              <section className="wizard-step">
                <h2>{t.reviewDraft}</h2>
                <div className="wizard-review-grid">
                  <div>
                    <span>{t.service}</span>
                    <strong>{service.name}</strong>
                  </div>
                  <div>
                    <span>{t.customerLabel}</span>
                    <strong>{customer?.name ?? t.selectCustomer}</strong>
                  </div>
                  <div>
                    <span>{t.basePrice}</span>
                    <strong>{formatINR(service.pricePaise, locale)}</strong>
                  </div>
                  <div>
                    <span>{t.configuredTax}</span>
                    <strong>
                      {formatINR(service.gstPaise, locale)} · {service.gstRateBp / 100}%
                    </strong>
                  </div>
                  <div className="wizard-total">
                    <span>{t.draftTotal}</span>
                    <strong>{formatINR(service.totalPaise, locale)}</strong>
                  </div>
                </div>
                <Toast tone="info">{t.draftOnlyNote}</Toast>
              </section>
            ) : null}
            {step === 4 ? (
              <section className="wizard-step" aria-labelledby="submission-heading">
                <h2 id="submission-heading">{t.submissionTitle}</h2>
                <p>{t.submissionDescription}</p>
                {submitState === 'closed' ? <Toast tone="info">{t.submissionClosed}</Toast> : null}
                {submitState === 'error' ? <Toast tone="error">{t.submissionFailed}</Toast> : null}
                {submitState === 'submitted' ? (
                  <Toast tone="success">{t.submissionSuccess}</Toast>
                ) : null}
                <Button
                  disabled={!draft || submitState === 'submitted'}
                  onClick={() => void submitDraft()}
                >
                  {t.submitOrder}
                </Button>
              </section>
            ) : null}
            <footer className="wizard-actions">
              {step > 0 ? (
                <Button tone="quiet" onClick={() => setStep((value) => value - 1)}>
                  {t.back}
                </Button>
              ) : (
                <span />
              )}
              {step < 4 ? (
                <Button
                  disabled={(step === 0 && !selectedService) || (step === 1 && !customerId)}
                  onClick={() => setStep((value) => value + 1)}
                >
                  {t.continue}
                </Button>
              ) : (
                <Badge tone="neutral">{t.notSubmitted}</Badge>
              )}
            </footer>
          </Card>
        </>
      ) : null}
    </main>
  );
}
