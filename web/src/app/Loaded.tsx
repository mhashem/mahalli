import type { ReactNode } from 'react';
import type { ApiError } from '../data/errors.ts';
import { Button } from '../ui/index.ts';
import type { Fetched, Paged } from './useFetch.ts';
import './app.css';

/** What a `useFetch` or `usePages` has: a word while it is on its way, a way to try again, or the thing itself. */
export function Loaded<T>({
  from,
  children,
}: {
  from: Pick<Fetched<T>, 'data' | 'error' | 'reload'>;
  children: (data: T) => ReactNode;
}) {
  const { data, error, reload } = from;
  if (data === null && !error) return <output className="app-waits">عم نجيب المعلومات…</output>;
  return (
    <>
      {error && <Failed error={error} again={reload} />}
      {data !== null && children(data)}
    </>
  );
}

function Failed({ error, again }: { error: ApiError; again?: () => void }) {
  return (
    <div role="alert" className="app-failed">
      <p>{error.message}</p>
      {again && error.status !== 404 && <Button onClick={again}>جرّب كمان مرة</Button>}
    </div>
  );
}

/** Under a list of `usePages`: brings its next page. */
export function More<T>({ of: { more, moreBusy, moreError } }: { of: Paged<T> }) {
  if (!more) return null;
  return (
    <div className="app-more">
      {moreError && <Failed error={moreError} />}
      <Button onClick={more} disabled={moreBusy}>
        كمان
      </Button>
    </div>
  );
}

/** What went wrong with a form, over its button. Nothing without a text. */
export function Problem({ text }: { text: string | undefined }) {
  if (!text) return null;
  return (
    <p role="alert" className="app-problem">
      {text}
    </p>
  );
}
