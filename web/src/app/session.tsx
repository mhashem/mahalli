import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import { call } from '../data/api.ts';
import { ApiError } from '../data/errors.ts';
import { Button, Logo } from '../ui/index.ts';
import { Splash } from './Splash.tsx';
import './app.css';

/** One call to `/api/v1` as the person who is signed in. It throws an `ApiError`. */
export type Send = <T>(method: string, path: string, body?: unknown, signal?: AbortSignal) => Promise<T>;

export interface Session<Me> {
  me: Me;
  send: Send;
  signOut: () => Promise<void>;
}
/** What a sign-in page gets. */
export interface WayIn {
  door: string;
  /** They were in, and the server ended it: say so */
  ended: boolean;
  /** Call it with the answer of the server, `Me`, after a sign in or a sign up. */
  enter: (me: unknown) => void;
}
type State =
  | { at: 'asking' }
  | { at: 'failed'; error: ApiError }
  | { at: 'in'; me: unknown }
  | { at: 'out'; ended: boolean };

const Context = createContext<Session<unknown> | null>(null);

/** Only under a `SessionGate`. `Me` is what `GET <door>/me` answers. */
export function useSession<Me = unknown>(): Session<Me> {
  const session = useContext(Context);
  if (!session) throw new Error('useSession needs a SessionGate around it');
  return session as Session<Me>;
}

export interface SessionGateProps {
  /** Before `/me`, `/login` and `/logout` in the api: `/admin`, or nothing for the owner's */
  door: '' | '/admin';
  signIn: ComponentType<WayIn>;
  children: ReactNode;
}
/**
 * Shows its children to someone with a session, and `signIn` to anyone else. The address stays as it is, so
 * after signing in they are where they wanted to be.
 */
export function SessionGate({ door, signIn: Way, children }: SessionGateProps) {
  const [state, setState] = useState<State>({ at: 'asking' });
  const ask = useCallback(
    (signal?: AbortSignal) =>
      call('GET', `${door}/me`, { signal })
        .then((me): State => ({ at: 'in', me }))
        .catch((e: ApiError): State =>
          e.isRefusal ? { at: 'out', ended: false } : { at: 'failed', error: e },
        )
        .then((next) => !signal?.aborted && setState(next)),
    [door],
  );
  useEffect(() => {
    const stop = new AbortController();
    void ask(stop.signal);
    return () => stop.abort();
  }, [ask]);

  const session = useMemo(() => state.at === 'in' && open(door, state, setState), [door, state]);
  if (session) return <Context value={session}>{children}</Context>;
  if (state.at === 'out')
    return <Way door={door} ended={state.ended} enter={(me) => setState({ at: 'in', me })} />;
  if (state.at === 'failed') return <Closed error={state.error} again={() => void ask()} />;
  return <Splash />;
}

function open(door: string, state: State & { at: 'in' }, setState: (f: (now: State) => State) => void) {
  // a late answer to who was here before must not send away who is here now
  const leave = (ended: boolean) => setState((now) => (now === state ? { at: 'out', ended } : now));
  const send: Send = async (method, path, body, signal) => {
    try {
      return await call(method, path, { body, signal });
    } catch (e) {
      if (e instanceof ApiError && e.isRefusal) leave(true);
      throw e;
    }
  };
  const signOut = async () => {
    await send('POST', `${door}/logout`);
    leave(false);
  };
  return { me: state.me, send, signOut };
}

function Closed({ error, again }: { error: ApiError; again: () => void }) {
  return (
    <main className="app-broken">
      <Logo />
      <h1>{error.message}</h1>
      <Button kind="main" onClick={again}>
        جرّب كمان مرة
      </Button>
    </main>
  );
}
