import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiRequest } from '../../lib/api';
import messages from '../../messages/en.json';

const copy = messages.adminArea;
type ApplicationItem = Readonly<{
  id: string;
  applicantName: string;
  businessName: string;
  email: string;
  state: string;
  pin: string;
  status: string;
  emailVerifiedAt: string;
}>;
type ApplicationDetail = Readonly<{
  application: ApplicationItem & {
    mobile: string;
    city: string;
    decisionReason: string | null;
    invitedTier?: string;
    invitedParentId?: string;
  };
  documents: readonly { id: string; status: string }[];
}>;
type ApplicationPage = Readonly<{
  items: ApplicationItem[];
  page: number;
  pageSize: number;
  total: number;
}>;

export function AdminApplicationsPage() {
  const [result, setResult] = useState<ApplicationPage | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      setResult(await apiRequest<ApplicationPage>('/admin/applications'));
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : copy.applicationsLoadFailed);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <main className="admin-content">
      <header className="section-heading">
        <div>
          <h1>{copy.applications}</h1>
          <p>{copy.applicationsDescription}</p>
        </div>
        <button className="button button--quiet" onClick={() => void load()}>
          {copy.refresh}
        </button>
      </header>
      {error ? <p role="alert">{error}</p> : null}
      <div className="user-list">
        {result?.items.map((item) => (
          <article className="user-card" key={item.id}>
            <div>
              <strong>{item.applicantName}</strong>
              <span>
                {item.businessName} · {item.state} {item.pin}
              </span>
              <small>
                {item.email} · {item.status}
              </small>
            </div>
            <Link className="button button--quiet" to={`/admin/applications/${item.id}`}>
              {copy.reviewApplication}
            </Link>
          </article>
        ))}
        {result && result.items.length === 0 ? (
          <p className="empty-state">{copy.noApplications}</p>
        ) : null}
      </div>
    </main>
  );
}

export function AdminApplicationDetailPage() {
  const { id = '' } = useParams();
  const [detail, setDetail] = useState<ApplicationDetail | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reason, setReason] = useState('');
  const [tier, setTier] = useState('');
  const [parentId, setParentId] = useState('');
  const [documentUrl, setDocumentUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      setDetail(await apiRequest<ApplicationDetail>(`/admin/applications/${id}`));
      setError('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.applicationLoadFailed);
    }
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);
  async function decide(outcome: 'approve' | 'reject' | 'request-info') {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/admin/applications/${id}/${outcome}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          outcome === 'approve'
            ? {
                tier: detail?.application.invitedTier ?? tier,
                ...((detail?.application.invitedParentId ?? parentId.trim())
                  ? { parentId: detail?.application.invitedParentId ?? parentId.trim() }
                  : {}),
                ...(reason ? { reason } : {}),
              }
            : reason
              ? { reason }
              : {},
        ),
      });
      setNotice(copy.applicationActionSaved);
      setDocumentUrl('');
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.applicationActionFailed);
    } finally {
      setBusy(false);
    }
  }
  async function viewDocument(documentId: string) {
    setError('');
    try {
      const result = await apiRequest<{ url: string }>(
        `/admin/applications/${id}/documents/${documentId}/url`,
      );
      setDocumentUrl(result.url);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.applicationDocumentFailed);
    }
  }
  return (
    <main className="admin-content application-detail-page">
      <p>
        <Link to="/admin/applications">{copy.backToApplications}</Link>
      </p>
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      {detail ? (
        <>
          <header className="section-heading application-detail-heading">
            <div>
              <p className="eyebrow">{copy.applicationDetailEyebrow}</p>
              <h1>{detail.application.applicantName}</h1>
              <p>{detail.application.businessName}</p>
            </div>
            <span className="application-status-chip">
              {detail.application.status.replaceAll('_', ' ')}
            </span>
          </header>
          <div className="application-detail-grid">
            <section className="panel application-detail-panel">
              <h2>{copy.applicantDetails}</h2>
              <dl>
                <dt>{copy.email}</dt>
                <dd>{detail.application.email}</dd>
                <dt>{copy.mobile}</dt>
                <dd>{detail.application.mobile}</dd>
                <dt>{copy.location}</dt>
                <dd>
                  {detail.application.city}, {detail.application.state} {detail.application.pin}
                </dd>
                <dt>{copy.emailVerified}</dt>
                <dd>
                  {detail.application.emailVerifiedAt
                    ? new Date(detail.application.emailVerifiedAt).toLocaleString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                      })
                    : copy.notVerified}
                </dd>
              </dl>
            </section>
            <section className="panel application-detail-panel">
              <h2>{copy.applicationDocuments}</h2>
              {detail.documents.map((doc) => (
                <div className="document-row" key={doc.id}>
                  <span>
                    {copy.documentStatus}: {doc.status}
                  </span>
                  <button
                    className="button button--quiet"
                    onClick={() => void viewDocument(doc.id)}
                  >
                    {copy.viewDocument}
                  </button>
                </div>
              ))}
              {detail.documents.length === 0 ? <p>{copy.noDocuments}</p> : null}
              {documentUrl ? (
                <iframe className="document-viewer" title={copy.documentViewer} src={documentUrl} />
              ) : null}
            </section>
          </div>
          {detail.application.status === 'submitted' ||
          detail.application.status === 'needs_info' ? (
            <section className="panel application-review-panel">
              <h2>{copy.reviewActions}</h2>
              {detail.application.invitedTier ? (
                <p>{copy.invitationTierNotice}</p>
              ) : (
                <>
                  <label>
                    {copy.draftTier}
                    <select value={tier} onChange={(event) => setTier(event.target.value)}>
                      <option value="">{copy.selectDraftTier}</option>
                      <option value="master_distributor">{copy.masterDistributorDraft}</option>
                      <option value="distributor">{copy.distributorDraft}</option>
                      <option value="retailer">{copy.retailerDraft}</option>
                    </select>
                  </label>
                  <label>
                    {copy.draftParentId}
                    <input value={parentId} onChange={(event) => setParentId(event.target.value)} />
                  </label>
                </>
              )}
              <p>{copy.draftTierNotice}</p>
              <label>
                {copy.reviewReason}
                <textarea
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  maxLength={2_000}
                />
              </label>
              <div className="review-actions">
                <button
                  className="button"
                  disabled={busy || reason.trim().length === 0}
                  onClick={() => void decide('request-info')}
                >
                  {copy.requestInformation}
                </button>
                <button
                  className="button button--quiet"
                  disabled={busy || reason.trim().length === 0}
                  onClick={() => void decide('reject')}
                >
                  {copy.rejectApplication}
                </button>
                <button
                  className="button"
                  disabled={
                    busy ||
                    (!detail.application.invitedTier &&
                      (!tier || (tier !== 'master_distributor' && !parentId.trim())))
                  }
                  onClick={() => void decide('approve')}
                >
                  {copy.approveApplication}
                </button>
              </div>
            </section>
          ) : null}
        </>
      ) : null}
    </main>
  );
}
