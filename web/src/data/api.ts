import { ApiError } from './errors.ts';

export interface CallOptions {
  body?: unknown;
  /** A device's token. Without it the session cookie says who asks. */
  token?: string;
  timeout?: number;
  signal?: AbortSignal;
  fetch?: typeof fetch;
}
const NO_ANSWER = 'ما في إنترنت هلّق. جرّب بعد شوي.';
const NOT_OURS = 'في مشكلة عنّا. جرّب بعد شوي.';

function headers({ body, token }: CallOptions): Headers {
  const h = new Headers({ 'X-Mahalli': '1' });
  if (body !== undefined) h.set('Content-Type', 'application/json');
  if (token) h.set('Authorization', `Bearer ${token}`);
  return h;
}

async function failure(r: Response): Promise<ApiError> {
  const said = (await r.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
  const { code = 'bad_answer', message = NOT_OURS } = said?.error ?? {};
  return new ApiError(r.status, code, message, Number(r.headers.get('Retry-After')) || 0);
}

async function answer<T>(r: Response): Promise<T> {
  if (!r.ok) throw await failure(r);
  return (r.status === 204 ? undefined : await r.json()) as T;
}

/** Aborts after `timeout`, or when `outer` does. (`AbortSignal.any` is missing on older iPads.) */
function deadline(timeout: number, outer?: AbortSignal): { signal: AbortSignal; clear: () => void } {
  const stop = new AbortController();
  const abort = () => stop.abort();
  const timer = setTimeout(abort, timeout);
  outer?.addEventListener('abort', abort);
  if (outer?.aborted) abort();
  const clear = () => {
    clearTimeout(timer);
    outer?.removeEventListener('abort', abort);
  };
  return { signal: stop.signal, clear };
}

/** One call to `/api/v1`. It always ends: with an answer, or with an `ApiError` by the timeout at the latest. */
export async function call<T>(method: string, path: string, options: CallOptions = {}): Promise<T> {
  const { body, timeout = 15_000, fetch: send = fetch } = options;
  const { signal, clear } = deadline(timeout, options.signal);
  try {
    const r = await send(`/api/v1${path}`, {
      method,
      headers: headers(options),
      body: body === undefined ? null : JSON.stringify(body),
      signal,
    });
    return await answer<T>(r);
  } catch (e) {
    throw e instanceof ApiError ? e : new ApiError(0, 'no_answer', NO_ANSWER);
  } finally {
    clear();
  }
}
