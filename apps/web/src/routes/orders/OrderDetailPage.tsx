import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button } from '../../components/ui';
import { apiRequest } from '../../lib/api';
import messages from '../../messages/en.json';
import { useDocumentTitle } from '../../lib/useDocumentTitle';

type OrderDetail = {
  order: {
    id: string;
    number: string;
    status: string;
    recurrenceSourceOrder: { id: string; number: string } | null;
    uploadPurpose: 'query_answer' | 'output' | null;
    partnerRef: string;
    customerRef: string;
    serviceRef: string;
    pricePaise: number;
    gstPaise: number;
    customerFeePaise: number;
    submittedAt: string | null;
    completedAt: string | null;
    assignedTo?: string;
    slaDueAt: string | null;
    slaPausedTotalSubmittedSec: number;
    documents: Array<{
      id: string;
      purpose: string;
      documentType: string;
      contentType: string;
      size: number;
      status: string;
    }>;
    queries: Array<{
      id: string;
      reason: string;
      dueAt: string;
      openedAt: string;
      answeredAt: string | null;
      answer: string | null;
      documentIds: string[];
    }>;
  };
  timeline: Array<{
    id: string;
    actorKind: string;
    eventType: string;
    fromStatus: string | null;
    toStatus: string | null;
    occurredAt: string;
  }>;
};

const copy = messages.orderDetail;
const money = (paise: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
const date = (value: string | null) =>
  value
    ? new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Kolkata',
      }).format(new Date(value))
    : copy.notAvailable;

export function OrderDetailPage({ area }: Readonly<{ area: 'admin' | 'partner' }>) {
  useDocumentTitle(copy.pageTitle);
  const { id = '' } = useParams();
  const [data, setData] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [documentType, setDocumentType] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [uploadNotice, setUploadNotice] = useState('');
  const [statusLinkState, setStatusLinkState] = useState<
    'loading' | 'closed' | 'forbidden' | 'ready'
  >('loading');
  const [statusLink, setStatusLink] = useState<{
    expiresAt: string;
    generation: number;
    sharedOutputDocumentIds: string[];
  } | null>(null);
  const [shareSelection, setShareSelection] = useState<string[]>([]);
  const [oneTimeLink, setOneTimeLink] = useState('');
  const [statusLinkBusy, setStatusLinkBusy] = useState(false);
  const [statusLinkNotice, setStatusLinkNotice] = useState('');
  const [statusLinkError, setStatusLinkError] = useState('');
  const [confirmStatusLinkRevoke, setConfirmStatusLinkRevoke] = useState(false);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [confirmRefund, setConfirmRefund] = useState(false);
  const [refundBusy, setRefundBusy] = useState(false);
  const [refundNotice, setRefundNotice] = useState('');
  const [refundError, setRefundError] = useState('');
  const base = area === 'admin' ? `/admin/orders/${id}` : `/orders/${id}`;

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    void apiRequest<OrderDetail>(base)
      .then((result) => {
        if (current) setData(result);
      })
      .catch((cause: unknown) => {
        if (current) setError(cause instanceof Error ? cause.message : copy.loadFailed);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [base]);

  useEffect(() => {
    if (area !== 'admin') return;
    let current = true;
    void apiRequest<{ permissions: string[] }>('/auth/me')
      .then((session) => {
        if (current) setPermissions(session.permissions);
      })
      .catch(() => {
        if (current) setPermissions([]);
      });
    return () => {
      current = false;
    };
  }, [area]);

  async function refundOrder() {
    setRefundBusy(true);
    setRefundError('');
    setRefundNotice('');
    try {
      await apiRequest(`/admin/orders/${id}/refund`, { method: 'POST' });
      setData(await apiRequest<OrderDetail>(base));
      setRefundNotice(copy.refundDone);
      setConfirmRefund(false);
    } catch (cause) {
      setRefundError(
        (cause as { code?: string })?.code === 'ORDER_REFUNDS_CLOSED'
          ? copy.refundClosed
          : copy.refundFailed,
      );
    } finally {
      setRefundBusy(false);
    }
  }

  useEffect(() => {
    if (area !== 'partner') return;
    let current = true;
    void apiRequest<{
      kind: 'available';
      link: { expiresAt: string; generation: number; sharedOutputDocumentIds: string[] } | null;
    }>(`${base}/customer-status-link`)
      .then((result) => {
        if (!current) return;
        setStatusLink(result.link);
        setShareSelection(result.link?.sharedOutputDocumentIds ?? []);
        setStatusLinkState('ready');
      })
      .catch((cause: unknown) => {
        if (!current) return;
        const code = (cause as { code?: string })?.code;
        setStatusLinkState(code === 'CUSTOMER_STATUS_LINKS_CLOSED' ? 'closed' : 'forbidden');
      });
    return () => {
      current = false;
    };
  }, [area, base, data?.order.documents.length]);

  async function generateStatusLink() {
    setStatusLinkBusy(true);
    setStatusLinkError('');
    setStatusLinkNotice('');
    setOneTimeLink('');
    try {
      const result = await apiRequest<{
        kind: 'generated';
        url: string;
        expiresAt: string;
        generation: number;
        sharedOutputCount: number;
      }>(`${base}/customer-status-link`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sharedOutputDocumentIds: shareSelection }),
      });
      setOneTimeLink(result.url);
      setStatusLink({
        expiresAt: result.expiresAt,
        generation: result.generation,
        sharedOutputDocumentIds: shareSelection,
      });
      setStatusLinkNotice(copy.statusLinkGenerated);
    } catch (cause) {
      setStatusLinkError(
        (cause as { code?: string })?.code === 'CUSTOMER_STATUS_LINKS_CLOSED'
          ? copy.statusLinkClosed
          : copy.statusLinkFailed,
      );
    } finally {
      setStatusLinkBusy(false);
    }
  }

  async function revokeStatusLink() {
    setStatusLinkBusy(true);
    setStatusLinkError('');
    setStatusLinkNotice('');
    setOneTimeLink('');
    try {
      await apiRequest(`${base}/customer-status-link/revoke`, { method: 'POST' });
      setStatusLink(null);
      setConfirmStatusLinkRevoke(false);
      setStatusLinkNotice(copy.statusLinkRevoked);
    } catch {
      setStatusLinkError(copy.statusLinkFailed);
    } finally {
      setStatusLinkBusy(false);
    }
  }

  async function download(documentId: string) {
    setDownloading(documentId);
    setDownloadError('');
    try {
      const signed = await apiRequest<{ url: string }>(`${base}/documents/${documentId}/url`);
      window.location.assign(signed.url);
    } catch (cause) {
      setDownloadError(cause instanceof Error ? cause.message : copy.downloadFailed);
    } finally {
      setDownloading('');
    }
  }

  async function uploadDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || !uploadFile || !documentType.trim()) return;
    if (
      !['application/pdf', 'image/jpeg', 'image/png'].includes(uploadFile.type) ||
      uploadFile.size < 1 ||
      uploadFile.size > 10 * 1024 * 1024
    ) {
      setUploadError(copy.invalidUpload);
      return;
    }
    setUploading(true);
    setUploadError('');
    setUploadNotice('');
    try {
      const requested = await apiRequest<{ id: string; url: string }>(`${base}/documents`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          purpose: data.order.uploadPurpose,
          documentType: documentType.trim(),
          fileName: uploadFile.name,
          contentType: uploadFile.type,
          size: uploadFile.size,
        }),
      });
      const stored = await fetch(requested.url, {
        method: 'PUT',
        headers: { 'content-type': uploadFile.type },
        body: uploadFile,
      });
      if (!stored.ok) throw new Error(copy.uploadFailed);
      await apiRequest(`${base}/documents/${requested.id}/complete`, { method: 'POST' });
      setUploadFile(null);
      setDocumentType('');
      setUploadNotice(copy.uploadComplete);
      setData(await apiRequest<OrderDetail>(base));
    } catch {
      setUploadError(copy.uploadFailed);
    } finally {
      setUploading(false);
    }
  }

  return (
    <main className="admin-content order-detail-page" aria-labelledby="order-detail-title">
      <header className="page-heading order-detail-heading">
        <div>
          <p className="eyebrow">{copy.eyebrow}</p>
          <h1 id="order-detail-title">{data?.order.number ?? copy.title}</h1>
          <p>{copy.description}</p>
        </div>
        <Link
          className="button button--quiet"
          to={area === 'admin' ? '/admin/orders' : '/partner/orders/new'}
        >
          {area === 'admin' ? copy.backToQueue : copy.backToWorkspace}
        </Link>
      </header>
      {loading ? <p role="status">{copy.loading}</p> : null}
      {error ? (
        <p role="alert" className="form-error">
          {copy.loadFailed}
        </p>
      ) : null}
      {data ? (
        <>
          <section className="order-detail-summary" aria-label={copy.summary}>
            {data.order.recurrenceSourceOrder ? (
              <p className="order-recurrence-source">
                {copy.recurrenceSource}{' '}
                <Link
                  to={
                    area === 'admin'
                      ? `/admin/orders/${data.order.recurrenceSourceOrder.id}`
                      : `/partner/orders/${data.order.recurrenceSourceOrder.id}`
                  }
                >
                  {data.order.recurrenceSourceOrder.number}
                </Link>
              </p>
            ) : null}
            <div className="order-detail-state">
              <span>{copy.currentStatus}</span>
              <strong className={`order-status order-status--${data.order.status}`}>
                {copy.statuses[data.order.status as keyof typeof copy.statuses] ??
                  data.order.status}
              </strong>
            </div>
            <dl className="order-detail-facts">
              <div>
                <dt>{copy.customerRef}</dt>
                <dd>{data.order.customerRef}</dd>
              </div>
              <div>
                <dt>{copy.serviceRef}</dt>
                <dd>{data.order.serviceRef}</dd>
              </div>
              {area === 'admin' ? (
                <div>
                  <dt>{copy.partnerRef}</dt>
                  <dd>{data.order.partnerRef}</dd>
                </div>
              ) : null}
              <div>
                <dt>{copy.submitted}</dt>
                <dd>{date(data.order.submittedAt)}</dd>
              </div>
              <div>
                <dt>{copy.slaDue}</dt>
                <dd>{date(data.order.slaDueAt)}</dd>
              </div>
              <div>
                <dt>{copy.orderTotal}</dt>
                <dd>
                  {money(data.order.pricePaise + data.order.gstPaise + data.order.customerFeePaise)}
                </dd>
              </div>
            </dl>
          </section>

          <div className="order-detail-grid">
            {area === 'admin' &&
            ['completed', 'refunded'].includes(data.order.status) &&
            permissions.includes('orders.refund') ? (
              <section className="order-detail-panel" aria-labelledby="order-refund-title">
                <div className="order-detail-panel-heading">
                  <div>
                    <p className="eyebrow">{copy.refundTitle}</p>
                    <h2 id="order-refund-title">
                      {data.order.status === 'refunded'
                        ? copy.refundRecordedTitle
                        : copy.refundAction}
                    </h2>
                  </div>
                </div>
                {data.order.status === 'completed' ? (
                  <p className="customer-link-description">{copy.refundDescription}</p>
                ) : null}
                {data.order.status !== 'completed' ? null : confirmRefund ? (
                  <div
                    className="order-refund-confirm"
                    role="group"
                    aria-label={copy.refundConfirmTitle}
                  >
                    <p>{copy.refundConfirmText}</p>
                    <Button
                      tone="quiet"
                      disabled={refundBusy}
                      onClick={() => setConfirmRefund(false)}
                    >
                      {copy.refundCancel}
                    </Button>
                    <Button tone="danger" disabled={refundBusy} onClick={() => void refundOrder()}>
                      {refundBusy ? copy.refundWorking : copy.refundConfirm}
                    </Button>
                  </div>
                ) : (
                  <Button tone="danger" onClick={() => setConfirmRefund(true)}>
                    {copy.refundAction}
                  </Button>
                )}
                {refundError ? (
                  <p role="alert" className="form-error">
                    {refundError}
                  </p>
                ) : null}
                {refundNotice ? (
                  <p role="status" className="form-notice">
                    {refundNotice}
                  </p>
                ) : null}
              </section>
            ) : null}
            <section className="order-detail-panel" aria-labelledby="order-documents-title">
              <div className="order-detail-panel-heading">
                <div>
                  <p className="eyebrow">{copy.records}</p>
                  <h2 id="order-documents-title">{copy.documents}</h2>
                </div>
                <span>{data.order.documents.length}</span>
              </div>
              {data.order.documents.length ? (
                <ul className="order-document-list">
                  {data.order.documents.map((document) => (
                    <li key={document.id}>
                      <div>
                        <strong>{document.documentType}</strong>
                        <span>
                          {copy.purposes[document.purpose as keyof typeof copy.purposes] ??
                            copy.inputDocument}{' '}
                          · {formatBytes(document.size)}
                        </span>
                      </div>
                      {document.status === 'uploaded' ? (
                        <Button
                          tone="quiet"
                          type="button"
                          disabled={downloading === document.id}
                          onClick={() => void download(document.id)}
                        >
                          {downloading === document.id ? copy.preparingDownload : copy.download}
                        </Button>
                      ) : (
                        <span className="order-document-pending">{copy.pendingUpload}</span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="order-detail-empty">{copy.noDocuments}</p>
              )}
              {data.order.uploadPurpose ? (
                <form
                  className="order-document-upload"
                  onSubmit={(event) => void uploadDocument(event)}
                  noValidate
                >
                  <label>
                    {copy.documentType}
                    <input
                      value={documentType}
                      required
                      maxLength={100}
                      onChange={(event) => setDocumentType(event.target.value)}
                    />
                  </label>
                  <label>
                    {copy.chooseFile}
                    <input
                      type="file"
                      accept="application/pdf,image/jpeg,image/png"
                      required
                      onChange={(event) => setUploadFile(event.target.files?.[0] ?? null)}
                    />
                  </label>
                  <Button type="submit" disabled={uploading || !uploadFile}>
                    {uploading ? copy.uploading : copy.uploadDocument}
                  </Button>
                </form>
              ) : null}
              {uploadError ? (
                <p role="alert" className="form-error">
                  {uploadError}
                </p>
              ) : null}
              {uploadNotice ? (
                <p role="status" className="form-notice">
                  {uploadNotice}
                </p>
              ) : null}
              {downloadError ? (
                <p role="alert" className="form-error">
                  {copy.downloadFailed}
                </p>
              ) : null}
            </section>

            <section className="order-detail-panel" aria-labelledby="order-queries-title">
              <div className="order-detail-panel-heading">
                <div>
                  <p className="eyebrow">{copy.communication}</p>
                  <h2 id="order-queries-title">{copy.queries}</h2>
                </div>
                <span>{data.order.queries.length}</span>
              </div>
              {data.order.queries.length ? (
                <ol className="order-query-list">
                  {data.order.queries.map((query) => (
                    <li key={query.id}>
                      <div className="order-query-meta">
                        <strong>{date(query.openedAt)}</strong>
                        <span>{query.answeredAt ? copy.answered : copy.awaitingReply}</span>
                      </div>
                      <p>{query.reason}</p>
                      {query.answer ? <blockquote>{query.answer}</blockquote> : null}
                      <small>
                        {copy.dueAt} {date(query.dueAt)}
                      </small>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="order-detail-empty">{copy.noQueries}</p>
              )}
            </section>

            <section
              className="order-detail-panel order-timeline-panel"
              aria-labelledby="order-timeline-title"
            >
              <div className="order-detail-panel-heading">
                <div>
                  <p className="eyebrow">{copy.auditTrail}</p>
                  <h2 id="order-timeline-title">{copy.timeline}</h2>
                </div>
                <span>{data.timeline.length}</span>
              </div>
              {data.timeline.length ? (
                <ol className="order-timeline">
                  {data.timeline.map((event) => (
                    <li key={event.id}>
                      <span className="order-timeline-dot" aria-hidden="true" />
                      <div>
                        <strong>
                          {copy.events[event.eventType as keyof typeof copy.events] ??
                            copy.statusUpdated}
                        </strong>
                        <p>
                          {event.fromStatus && event.toStatus
                            ? `${event.fromStatus} → ${event.toStatus}`
                            : copy.eventRecorded}
                        </p>
                        <time dateTime={event.occurredAt}>{date(event.occurredAt)}</time>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="order-detail-empty">{copy.noEvents}</p>
              )}
            </section>
            {area === 'partner' ? (
              <section
                className="order-detail-panel customer-link-panel"
                aria-labelledby="customer-link-title"
              >
                <div className="order-detail-panel-heading">
                  <div>
                    <p className="eyebrow">{copy.customerSharingEyebrow}</p>
                    <h2 id="customer-link-title">{copy.customerSharingTitle}</h2>
                  </div>
                  <span aria-hidden="true">↗</span>
                </div>
                <p className="customer-link-description">{copy.customerSharingDescription}</p>
                {statusLinkState === 'loading' ? (
                  <p role="status">{copy.statusLinkLoading}</p>
                ) : null}
                {statusLinkState === 'closed' ? (
                  <p className="customer-link-closed" role="status">
                    {copy.statusLinkClosed}
                  </p>
                ) : null}
                {statusLinkState === 'forbidden' ? (
                  <p className="order-detail-empty">{copy.statusLinkNoPermission}</p>
                ) : null}
                {statusLinkState === 'ready' ? (
                  <>
                    {data.order.documents.some(
                      (document) => document.purpose === 'output' && document.status === 'uploaded',
                    ) ? (
                      <fieldset className="customer-link-options">
                        <legend>{copy.chooseSharedOutputs}</legend>
                        {data.order.documents
                          .filter(
                            (document) =>
                              document.purpose === 'output' && document.status === 'uploaded',
                          )
                          .map((document) => (
                            <label key={document.id}>
                              <input
                                type="checkbox"
                                checked={shareSelection.includes(document.id)}
                                onChange={(event) =>
                                  setShareSelection((selected) =>
                                    event.target.checked
                                      ? [...selected, document.id]
                                      : selected.filter((id) => id !== document.id),
                                  )
                                }
                              />
                              <span>{document.documentType}</span>
                            </label>
                          ))}
                      </fieldset>
                    ) : (
                      <p className="customer-link-no-files">{copy.noOutputsToShare}</p>
                    )}
                    {statusLink ? (
                      <p className="customer-link-expiry">
                        {copy.activeStatusLink} · {copy.expiresAt} {date(statusLink.expiresAt)}
                      </p>
                    ) : (
                      <p className="customer-link-expiry">{copy.noActiveStatusLink}</p>
                    )}
                    <div className="customer-link-actions">
                      <Button
                        type="button"
                        disabled={statusLinkBusy}
                        onClick={() => void generateStatusLink()}
                      >
                        {statusLinkBusy ? copy.statusLinkWorking : copy.generateStatusLink}
                      </Button>
                      {statusLink ? (
                        <Button
                          tone="danger"
                          type="button"
                          disabled={statusLinkBusy}
                          onClick={() => setConfirmStatusLinkRevoke(true)}
                        >
                          {copy.revokeStatusLink}
                        </Button>
                      ) : null}
                    </div>
                    {confirmStatusLinkRevoke ? (
                      <div
                        className="customer-link-confirm"
                        role="group"
                        aria-label={copy.confirmRevokeStatusLink}
                      >
                        <p>{copy.revokeStatusLinkConfirm}</p>
                        <Button
                          tone="danger"
                          type="button"
                          disabled={statusLinkBusy}
                          onClick={() => void revokeStatusLink()}
                        >
                          {copy.confirmRevokeStatusLink}
                        </Button>
                        <Button
                          tone="quiet"
                          type="button"
                          disabled={statusLinkBusy}
                          onClick={() => setConfirmStatusLinkRevoke(false)}
                        >
                          {copy.cancelRevokeStatusLink}
                        </Button>
                      </div>
                    ) : null}
                    {oneTimeLink ? (
                      <div className="customer-link-once" role="status">
                        <strong>{copy.copyLinkOnce}</strong>
                        <p>{copy.rotateLinkNote}</p>
                        <div className="customer-link-value">
                          <code>{oneTimeLink}</code>
                          <Button
                            tone="quiet"
                            type="button"
                            onClick={() =>
                              void navigator.clipboard
                                .writeText(oneTimeLink)
                                .then(() => setStatusLinkNotice(copy.statusLinkCopied))
                                .catch(() => setStatusLinkError(copy.statusLinkCopyFailed))
                            }
                          >
                            {copy.copyStatusLink}
                          </Button>
                        </div>
                      </div>
                    ) : null}
                    {statusLinkNotice ? (
                      <p className="form-notice" role="status">
                        {statusLinkNotice}
                      </p>
                    ) : null}
                    {statusLinkError ? (
                      <p className="form-error" role="alert">
                        {statusLinkError}
                      </p>
                    ) : null}
                  </>
                ) : null}
              </section>
            ) : null}
          </div>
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
