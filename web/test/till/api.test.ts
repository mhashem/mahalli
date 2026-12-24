import { afterEach, expect, it, vi } from 'vitest';
import { call } from '../../src/data/api.ts';

afterEach(() => vi.useRealTimers());
const answering = (body: string | null, init?: ResponseInit) => {
  const calls: [string, RequestInit][] = [];
  const send: typeof fetch = async (url, options = {}) => {
    calls.push([String(url), options]);
    return new Response(body, init);
  };
  return { send, calls };
};

it('sends JSON with the token, and gives back the answer', async () => {
  const { send, calls } = answering('{"ok":1}');
  expect(await call('POST', '/sync', { body: { a: 1 }, token: 'abc', fetch: send })).toEqual({ ok: 1 });
  const [url, { method, body, headers }] = calls[0]!;
  expect([url, method, body]).toEqual(['/api/v1/sync', 'POST', '{"a":1}']);
  expect(Object.fromEntries(headers as Headers)).toEqual({
    authorization: 'Bearer abc',
    'content-type': 'application/json',
    'x-mahalli': '1',
  });
});

it('takes an empty answer', async () => {
  const { send } = answering(null, { status: 204 });
  expect(await call('POST', '/logout', { fetch: send })).toBeUndefined();
});

it("gives the server's words and wait when it refuses", async () => {
  const { send } = answering('{"error":{"code":"too_many","message":"على مهلك"}}', {
    status: 429,
    headers: { 'Retry-After': '30' },
  });
  await expect(call('POST', '/login', { fetch: send })).rejects.toMatchObject({
    status: 429,
    code: 'too_many',
    message: 'على مهلك',
    retryAfter: 30,
  });
});

it('has words of its own when the answer is not ours', async () => {
  const page = answering('<html>', { status: 502 }).send;
  await expect(call('GET', '/me', { fetch: page })).rejects.toMatchObject({
    status: 502,
    code: 'bad_answer',
  });
  const wifi = answering('<html>').send;
  await expect(call('GET', '/me', { fetch: wifi })).rejects.toMatchObject({ status: 0, code: 'no_answer' });
});

const never: typeof fetch = (_, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
  });
it('ends a call that never answers', async () => {
  vi.useFakeTimers();
  const asked = expect(call('GET', '/me', { fetch: never, timeout: 5000 })).rejects.toMatchObject({
    status: 0,
  });
  await vi.advanceTimersByTimeAsync(5000);
  await asked;
});
