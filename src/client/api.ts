export class ApiError extends Error {
  constructor(message: string, public status: number, public details?: unknown) {
    super(message);
  }
}

const sessionLost = new Set<() => void>();
/** Called when the server says the session is gone (PIN reset, logged out elsewhere). Returns an unsubscribe. */
export function onSessionLost(fn: () => void) {
  sessionLost.add(fn);
  return () => { sessionLost.delete(fn); };
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${url}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const text = await res.text();
  let data: { error?: string; details?: unknown } | null = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiError('The server sent an unexpected reply. Is the API running?', 502);
  }
  if (res.status === 401 && !url.startsWith('/auth/')) for (const fn of sessionLost) fn();
  if (!res.ok) throw new ApiError(data?.error ?? res.statusText, res.status, data?.details);
  return data as T;
}

/** Sends a file as-is (for restoring a backup). */
async function upload<T>(url: string, file: Blob): Promise<T> {
  const res = await fetch(`/api${url}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file, credentials: 'same-origin' });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error ?? res.statusText, res.status);
  return data as T;
}

/**
 * A change sent twice while the first is still on its way (a double click on Submit, Hire, Create…)
 * is sent once: the second call gets the same answer.
 */
const inFlight = new Map<string, Promise<unknown>>();
function once<T>(method: string, url: string, body?: unknown): Promise<T> {
  const key = `${method} ${url} ${body === undefined ? '' : JSON.stringify(body)}`;
  const running = inFlight.get(key);
  if (running) return running as Promise<T>;
  const p = request<T>(method, url, body).finally(() => inFlight.delete(key));
  inFlight.set(key, p);
  return p;
}

export const api = {
  upload,
  get: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body?: unknown) => once<T>('POST', url, body ?? {}),
  put: <T>(url: string, body?: unknown) => once<T>('PUT', url, body ?? {}),
  del: <T>(url: string) => once<T>('DELETE', url),
};
