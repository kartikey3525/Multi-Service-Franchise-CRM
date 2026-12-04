import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AreaLayout } from '../../components/AreaLayout';
import { apiRequest } from '../../lib/api';
import messages from '../../messages/en.json';

type Upload = Readonly<{ key: string; url: string; headers: Record<string, string> }>;

export function ApplicationPage({ verify = false }: Readonly<{ verify?: boolean }>) {
  const [search] = useSearchParams();
  const invitationToken = search.get('invite') ?? undefined;
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  useEffect(() => {
    if (!verify) return;
    const token = search.get('token');
    if (!token) {
      setError(messages.application.invalidLink);
      return;
    }
    void apiRequest<{ verified: boolean; message: string }>(
      `/public/applications/verify-email?token=${encodeURIComponent(token)}`,
    )
      .then((result) => setMessage(result.message))
      .catch(() => setError(messages.application.invalidLink));
  }, [search, verify]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWorking(true);
    setError('');
    setMessage('');
    const form = event.currentTarget;
    const data = new FormData(form);
    const files = data
      .getAll('documents')
      .filter((item): item is File => item instanceof File && item.size > 0);
    try {
      const result = await apiRequest<{ uploads: Upload[] }>('/public/applications', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          applicantName: data.get('applicantName'),
          email: data.get('email'),
          mobile: data.get('mobile'),
          businessName: data.get('businessName'),
          city: data.get('city'),
          state: data.get('state'),
          pin: data.get('pin'),
          ...(invitationToken ? { invitationToken } : {}),
          documents: files.map((file) => ({ contentType: file.type, size: file.size })),
        }),
      });
      await Promise.all(
        result.uploads.map(async (upload, index) => {
          const file = files[index];
          if (!file) throw new Error('upload');
          const response = await fetch(upload.url, {
            method: 'PUT',
            headers: upload.headers,
            body: file,
          });
          if (!response.ok) throw new Error('upload');
        }),
      );
      setMessage(messages.application.submitted);
      form.reset();
    } catch (reason) {
      setError(
        reason instanceof Error && reason.message !== 'upload'
          ? reason.message
          : messages.application.failed,
      );
    } finally {
      setWorking(false);
    }
  }

  return (
    <AreaLayout area="public">
      <section className="panel">
        <h1>{verify ? messages.application.verifyTitle : messages.application.title}</h1>
        {verify ? (
          <p role="status">{error || message}</p>
        ) : (
          <>
            <p>{messages.application.intro}</p>
            {invitationToken ? <p role="note">{messages.application.invitedNotice}</p> : null}
            <form onSubmit={(event) => void submit(event)}>
              {(
                [
                  'applicantName',
                  'email',
                  'mobile',
                  'businessName',
                  'city',
                  'state',
                  'pin',
                ] as const
              ).map((field) => (
                <label key={field}>
                  {messages.application[field]}
                  <input
                    name={field}
                    type={field === 'email' ? 'email' : 'text'}
                    required
                    maxLength={field === 'pin' ? 6 : undefined}
                    pattern={field === 'pin' ? '\\d{6}' : undefined}
                  />
                </label>
              ))}
              <label>
                {messages.application.documents}
                <input
                  name="documents"
                  type="file"
                  accept="application/pdf,image/jpeg,image/png"
                  multiple
                />
              </label>
              <small>{messages.application.documentLimit}</small>
              <button className="button" type="submit" disabled={working}>
                {working ? messages.application.working : messages.application.submit}
              </button>
            </form>
          </>
        )}
        {message && !verify ? <p role="status">{message}</p> : null}
        {error ? <p role="alert">{error}</p> : null}
      </section>
    </AreaLayout>
  );
}
