// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Loaded, More } from '../src/app/Loaded.tsx';
import { go, usePlace } from '../src/app/router.tsx';
import { SessionGate, useSession, type WayIn } from '../src/app/session.tsx';
import { SignIn } from '../src/app/SignIn.tsx';
import { useFetch, usePages } from '../src/app/useFetch.ts';
import { useSending } from '../src/app/useSending.ts';

/** A server of a few answers: what a route says next, or `undefined` for a call that never ends. */
type Answer = { status?: number; body?: unknown } | undefined;
const answers = new Map<string, Answer[]>();
const calls: string[] = [];
/** The last answer stays. */
const will = (route: string, ...list: Answer[]) => void answers.set(route, list);
const refused = { status: 401, body: { error: { code: 'unauthorized', message: 'فوت من جديد' } } };
const broken = { status: 500, body: { error: { code: 'internal', message: 'في مشكلة عنّا' } } };

const server: typeof fetch = (input, init) => {
  const route = `${init?.method} ${String(input).replace('/api/v1', '')}`;
  calls.push(route);
  const list = answers.get(route) ?? [];
  const next = list.length > 1 ? list.shift() : list[0];
  if (!next)
    return new Promise((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    });
  const { status = 200, body } = next;
  return Promise.resolve(new Response(status === 204 ? null : JSON.stringify(body), { status }));
};

beforeEach(() => {
  answers.clear();
  calls.length = 0;
  vi.stubGlobal('fetch', server);
  will('GET /admin/me', { body: { name: 'نور' } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});

const tap = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const seen = (text: string | RegExp) => screen.findByText(text);

function Inside() {
  const { me, send, signOut } = useSession<{ name: string }>();
  return (
    <>
      <p>{`أهلا ${me.name}`}</p>
      <button onClick={() => void send('POST', '/thing', { a: 1 }).catch(() => {})}>do</button>
      <button onClick={() => void signOut()}>out</button>
    </>
  );
}
const AdminSignIn = (way: WayIn) => <SignIn title="الإدارة" {...way} />;
const gate = (inside = <Inside />) => (
  <SessionGate door="/admin" signIn={AdminSignIn}>
    {inside}
  </SessionGate>
);

describe('SessionGate', () => {
  it('opens with a session, and asks for one without', async () => {
    const { unmount } = render(gate());
    await seen('أهلا نور');
    unmount();
    will('GET /admin/me', refused);
    render(gate());
    expect(await screen.findByRole('heading', { name: 'الإدارة' })).toBeTruthy();
    expect(screen.queryByText(/خلصت/)).toBeNull();
  });

  it('signs in, and says what the server says when it is refused', async () => {
    will('GET /admin/me', refused);
    will(
      'POST /admin/login',
      { status: 401, body: { error: { code: 'unauthorized', message: 'الرقم أو كلمة السر غلط' } } },
      { body: { name: 'رنا' } },
    );
    render(gate());
    await screen.findByLabelText('رقم التلفون');
    type('رقم التلفون', '03 000 001');
    type('كلمة السر', 'long enough');
    await tap('فوت');
    await seen('الرقم أو كلمة السر غلط');
    expect((screen.getByLabelText('رقم التلفون') as HTMLInputElement).value).toBe('03 000 001');
    await tap('فوت');
    await seen('أهلا رنا');
  });

  it('goes back to sign in when the session ended elsewhere, and then to the same page', async () => {
    history.replaceState(null, '', '/admin/accounts/7?filter=late');
    will('POST /thing', refused);
    will('POST /admin/login', { body: { name: 'نور' } });
    render(gate());
    await tap('do');
    await seen(/خلصت/);
    type('رقم التلفون', '03 000 001');
    type('كلمة السر', 'long enough');
    await tap('فوت');
    await seen('أهلا نور');
    expect(location.pathname + location.search).toBe('/admin/accounts/7?filter=late');
  });

  it('stays in on a 401 that is not from our server', async () => {
    will('POST /thing', { status: 401, body: 'a café' });
    render(gate());
    await tap('do');
    await waitFor(() => expect(calls).toContain('POST /thing'));
    await seen('أهلا نور');
  });

  it('offers to try again when nobody answers, and does not ask for a password', async () => {
    will('GET /admin/me', broken, { body: { name: 'نور' } });
    render(gate());
    await seen('في مشكلة عنّا');
    expect(screen.queryByLabelText('كلمة السر')).toBeNull();
    await tap('جرّب كمان مرة');
    await seen('أهلا نور');
  });

  it('signs out', async () => {
    will('POST /admin/logout', { status: 204 });
    render(gate());
    await tap('out');
    await screen.findByLabelText('كلمة السر');
    expect(screen.queryByText(/خلصت/)).toBeNull();
  });
});

function Thing({ id }: { id: number }) {
  const thing = useFetch<{ name: string }>(`/things/${id}`);
  return (
    <>
      <Loaded from={thing}>{(t) => <p>{t.name}</p>}</Loaded>
      <button onClick={thing.reload}>again</button>
      <button onClick={() => thing.put({ name: 'changed' })}>put</button>
    </>
  );
}

describe('useFetch and Loaded', () => {
  it('waits, fails with a way to try again, then shows', async () => {
    will('GET /things/1', undefined);
    const { unmount } = render(gate(<Thing id={1} />));
    expect((await screen.findByRole('status')).textContent).toContain('عم نجيب');
    unmount();
    will('GET /things/1', broken, { body: { name: 'one' } });
    render(gate(<Thing id={1} />));
    expect((await screen.findByRole('alert')).textContent).toContain('في مشكلة عنّا');
    await tap('جرّب كمان مرة');
    await seen('one');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('never shows one thing at the address of another', async () => {
    will('GET /things/1', { body: { name: 'one' } });
    will('GET /things/2', undefined);
    const { rerender } = render(gate(<Thing id={1} />));
    await seen('one');
    rerender(gate(<Thing id={2} />));
    expect(screen.queryByText('one')).toBeNull();
    expect(screen.getByRole('status')).toBeTruthy();
  });

  it('keeps what is there while it asks again and when that fails', async () => {
    will('GET /things/1', { body: { name: 'one' } }, broken);
    render(gate(<Thing id={1} />));
    await seen('one');
    await tap('again');
    expect(screen.getByText('one')).toBeTruthy();
    await screen.findByRole('alert');
    expect(screen.getByText('one')).toBeTruthy();
  });

  it('takes the answer of a change in place of asking again', async () => {
    will('GET /things/1', { body: { name: 'one' } });
    render(gate(<Thing id={1} />));
    await seen('one');
    await tap('put');
    await seen('changed');
    expect(calls.filter((c) => c === 'GET /things/1')).toHaveLength(1);
  });

  it('takes an answer that comes after it asked again, and none that is of another address', async () => {
    const first: { put?: (data: { name: string }) => void } = {};
    function Late({ id }: { id: number }) {
      const thing = useFetch<{ name: string }>(`/things/${id}`);
      // as a change does that was sent at the first drawing
      useEffect(() => void (first.put ??= thing.put));
      return (
        <>
          <p>{`${thing.data?.name} ${thing.busy ? 'busy' : 'free'}`}</p>
          <button onClick={thing.reload}>again</button>
        </>
      );
    }
    will('GET /things/1', { body: { name: 'one' } }, undefined);
    const { promise: answer, resolve: give } = Promise.withResolvers<Response>();
    const { rerender } = render(gate(<Late id={1} />));
    await seen('one free');
    await tap('again');
    act(() => first.put?.({ name: 'changed' }));
    await seen('changed free');
    vi.stubGlobal('fetch', () => answer);
    rerender(gate(<Late id={2} />));
    act(() => first.put?.({ name: 'old' }));
    await act(async () => give(new Response(JSON.stringify({ name: 'two' }))));
    await seen('two free');
  });
});

function List({ q }: { q: string }) {
  const list = usePages<{ id: string }>(`/things${q}`);
  return (
    <>
      <Loaded from={list}>
        {(items) => <p aria-busy={list.busy}>{items.map((i) => i.id).join(' ')}</p>}
      </Loaded>
      <More of={list} />
      <button onClick={list.reload}>again</button>
    </>
  );
}
const page = (next: string | null, ...ids: string[]) => ({
  body: { items: ids.map((id) => ({ id })), next },
});

describe('usePages and More', () => {
  it('adds page after page until the last', async () => {
    will('GET /things', page('c1', 'a', 'b'));
    will('GET /things?cursor=c1', broken, page('c2', 'c'));
    will('GET /things?cursor=c2', page(null, 'd'));
    render(gate(<List q="" />));
    await seen('a b');
    await tap('كمان');
    await screen.findByRole('alert');
    await tap('كمان');
    await seen('a b c');
    await tap('كمان');
    await seen('a b c d');
    expect(screen.queryByRole('button', { name: 'كمان' })).toBeNull();
  });

  it('keeps the old rows until those of a new search come, and starts from their first page', async () => {
    will('GET /things?q=x', page('c 1', 'a'));
    will('GET /things?q=x&cursor=c+1', page(null, 'b'));
    will('GET /things?q=y', page(null, 'z'));
    const { rerender } = render(gate(<List q="?q=x" />));
    await seen('a');
    await tap('كمان');
    await seen('a b');
    rerender(gate(<List q="?q=y" />));
    expect(screen.getByText('a b').getAttribute('aria-busy')).toBe('true');
    expect((await seen('z')).getAttribute('aria-busy')).toBe('false');
  });
});

const done = vi.fn();
function Form() {
  const { send } = useSession();
  const save = useSending(async (n: number) => {
    await send('POST', '/thing', { n });
    done();
  });
  return (
    <>
      <button onClick={() => save.run(1)}>save</button>
      <p>{save.busy ? 'busy' : 'free'}</p>
      {save.error && <p>{save.error.message}</p>}
    </>
  );
}

describe('useSending', () => {
  beforeEach(() => done.mockClear());
  it('sends once however often it is tapped', async () => {
    will('POST /thing', undefined);
    render(gate(<Form />));
    const button = await screen.findByRole('button', { name: 'save' });
    button.click();
    button.click();
    await seen('busy');
    expect(calls.filter((c) => c === 'POST /thing')).toHaveLength(1);
  });
  it('gives the error, and forgets it at the next try', async () => {
    will('POST /thing', broken, { body: {} });
    render(gate(<Form />));
    await tap('save');
    await seen('في مشكلة عنّا');
    expect(screen.getByText('free')).toBeTruthy();
    await tap('save');
    await waitFor(() => expect(done).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('في مشكلة عنّا')).toBeNull();
  });
});

function Here() {
  const { parts, query } = usePlace('/admin');
  return <p>{`${parts.join('>')} ${query.get('filter')}`}</p>;
}

describe('usePlace', () => {
  it.each([
    ['/admin', ' null'],
    ['/admin/', ' null'],
    ['/admin/accounts/7?filter=late', 'accounts>7 late'],
  ])('%s', (path, text) => {
    history.replaceState(null, '', path);
    render(<Here />);
    expect(screen.getByText((_, e) => e?.tagName === 'P' && e.textContent === text)).toBeTruthy();
  });
  it('follows a change of the query alone', async () => {
    history.replaceState(null, '', '/admin/accounts');
    render(<Here />);
    go('/admin/accounts?filter=trial');
    await seen('accounts trial');
  });
});
