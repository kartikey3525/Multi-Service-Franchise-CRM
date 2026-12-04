export type ApiError = Readonly<{
  code: string;
  message: string;
  details?: unknown;
  requestId: string;
}>;

export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? 'GET').toUpperCase();
  const csrfToken = sessionStorage.getItem('crm_csrf_token');
  const response = await fetch(`/api/v1${path}`, {
    credentials: 'include',
    headers: {
      accept: 'application/json',
      ...(method !== 'GET' && csrfToken ? { 'x-csrf-token': csrfToken } : {}),
      ...init?.headers,
    },
    ...init,
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as ApiError | null;
    throw new ApiRequestError(
      body?.message ?? `API request failed (${response.status})`,
      body?.code ?? 'REQUEST_FAILED',
      response.status,
      body?.details,
    );
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
