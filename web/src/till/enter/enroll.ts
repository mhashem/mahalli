import { call } from '../../data/api.ts';
import { ApiError } from '../../data/errors.ts';
import type { Device } from '../../data/store.ts';

const MARK = '#enroll=';
const NOT_A_CODE = 'هيدا مش رمز محلّي. انسخه كلّه من صفحة صاحب المحل.';
const OLD_CODE = 'هالرمز ما بقى يشتغل. خود رمز جديد من صفحة صاحب المحل.';

/** The code inside what a person pasted or scanned: the code alone, or the whole address. Null when there is none. */
export function readCode(text: string): string | null {
  const start = text.indexOf(MARK);
  const code = (start < 0 ? text : text.slice(start + MARK.length)).trim();
  return /^[\w-]{16,200}$/.test(code) ? code : null;
}

/** Takes the code out of the address bar and out of the history, so that nobody finds it there later. */
export function takeCode(): string | null {
  if (!location.hash.startsWith(MARK)) return null;
  const code = readCode(location.hash);
  history.replaceState(history.state, '', location.pathname + location.search);
  return code;
}

/** Asks the server whose code this is. Rejects with words that can be shown. */
export async function deviceOf(text: string): Promise<Device> {
  const token = readCode(text);
  if (!token) throw new Error(NOT_A_CODE);
  try {
    const { id, name, number, branchId } = await call<Omit<Device, 'token'>>('GET', '/device', { token });
    return { id, name, number, branchId, token };
  } catch (e) {
    throw e instanceof ApiError && e.isRefusal ? new Error(OLD_CODE, { cause: e }) : e;
  }
}
