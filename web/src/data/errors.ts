/** What can stop a person at the till, in words that say how to fix it. */
const MESSAGES = {
  disk_full: 'كل بيعاتك محفوظة، بس الجهاز مليان وهالعملية ما انحفظت. امحي صور أو برامج وجرّب كمان مرة.',
  storage: 'هالعملية ما انحفظت. سكّر البرنامج وافتحو وجرّب كمان مرة.',
  blocked: 'البرنامج مفتوح بشبّاك تاني. سكّرو وجرّب كمان مرة.',
  no_device: 'هالجهاز بعدو مش مربوط بمحل. خلّي صاحب المحل يربطو.',
  no_user: 'اختار اسمك واكتب رقمك السرّي بالأول.',
  unsent: 'في عمليات بعدها ما وصلت. شبّك عالإنترنت وتأكّد من ساعة الجهاز لتوصل، وبعدين غيّر المحل.',
  unsent_refused:
    'في عمليات من «{branch}» بعدها ما وصلت. اربط الجهاز بـ«{branch}» بالأول لتوصل، وبعدين انقلو.',
} as const;
export type TillProblem = keyof typeof MESSAGES;

export class TillError extends Error {
  readonly code: TillProblem;
  constructor(code: TillProblem, { cause, branch = '' }: { cause?: unknown; branch?: string } = {}) {
    super(MESSAGES[code].replaceAll('{branch}', branch), { cause });
    this.name = 'TillError';
    this.code = code;
  }
}

/** `status` 0: no answer came, or not one of ours (a café's sign-in page, for example). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfter: number;
  constructor(status: number, code: string, message: string, retryAfter = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
  /** The server's log is not the one we pulled: it was put back from a backup. */
  get isLogChanged(): boolean {
    return this.status === 409 && this.code === 'log_changed';
  }
  /** Our server does not know this token. A 401 from anything in between must not stop the sync for good. */
  get isRefusal(): boolean {
    return this.status === 401 && this.code === 'unauthorized';
  }
}
