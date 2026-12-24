import type { ShopEvent, User } from '../../src/domain/events.ts';

interface Body {
  events: ShopEvent[];
  after: number;
  pending: number;
  version: string;
}
interface Branch {
  log: { seq: number; event: ShopEvent }[];
  /** How often each event id was sent, so a test can see a double that the server hid. */
  sent: Map<string, number>;
}
export type Reply = { status: number; body: unknown; headers?: Record<string, string> };
const refuse = (status: number, code: string): Reply => ({
  status,
  body: { error: { code, message: 'لأ' } },
});

/** Keeps the rules of `POST /sync` in docs/api.md, and fails on demand. */
export class FakeServer {
  readonly branches = new Map<string, Branch>();
  readonly tokens = new Map<string, string>();
  readonly calls: Body[] = [];
  people: User[] = [];
  subscription = 'active';
  pageDown = 1000;
  /** The network is cut: nothing arrives. */
  down = false;
  /** The server stores the next so many calls, but their answers get lost. */
  loseAnswers = 0;
  /** Answer the next calls with these instead. */
  readonly replies: Reply[] = [];
  bad: (e: ShopEvent) => boolean = () => false;
  /** Its time is too far ahead for now. */
  ahead: (e: ShopEvent) => boolean = () => false;

  private gate: { arrived: () => void; open: Promise<void> } | null = null;

  /** Holds the next call before the server looks at it. */
  pause(): { arrived: Promise<void>; goOn: () => void } {
    const arrived = Promise.withResolvers<void>();
    const open = Promise.withResolvers<void>();
    this.gate = { arrived: arrived.resolve, open: open.promise };
    return { arrived: arrived.promise, goOn: open.resolve };
  }

  enroll(token: string, branchId = 'b1'): void {
    this.tokens.set(token, branchId);
    if (!this.branches.has(branchId)) this.branches.set(branchId, { log: [], sent: new Map() });
  }
  branch(id = 'b1'): Branch {
    const b = this.branches.get(id);
    if (!b) throw new Error(`no branch ${id}`);
    return b;
  }
  events(id = 'b1'): ShopEvent[] {
    return this.branch(id).log.map((x) => x.event);
  }
  add(event: ShopEvent, branchId = 'b1'): void {
    const { log } = this.branch(branchId);
    log.push({ seq: log.length + 1, event });
  }

  handle(authorization: string | null, body: Body): Reply {
    const reply = this.replies.shift();
    if (reply) return reply;
    const id = this.tokens.get(authorization?.replace('Bearer ', '') ?? '');
    if (!id) return refuse(401, 'unauthorized');
    if (body.events.length > 500) return refuse(400, 'bad_request');
    this.calls.push(body);
    return { status: 200, body: this.sync(id, body) };
  }

  private sync(id: string, body: Body) {
    const { log, sent } = this.branch(id);
    const known = new Set(log.map((x) => x.event.id));
    const accepted: string[] = [];
    const rejected: { id: string; reason: string }[] = [];
    const retry: string[] = [];
    for (const event of body.events) {
      sent.set(event.id, (sent.get(event.id) ?? 0) + 1);
      if (this.ahead(event) || (event.type === 'undone' && retry.includes(event.eventId))) {
        retry.push(event.id);
        continue;
      }
      if (this.bad(event)) {
        rejected.push({ id: event.id, reason: 'bad' });
        continue;
      }
      if (!known.has(event.id)) this.add(event, id);
      known.add(event.id);
      accepted.push(event.id);
    }
    const after = log.filter((x) => x.seq > body.after);
    return {
      accepted,
      rejected,
      retry,
      events: after.slice(0, this.pageDown),
      more: after.length > this.pageDown,
      people: this.people,
      branch: { name: 'محل التجربة' },
      subscription: { status: this.subscription },
    };
  }

  /** Stands in for `fetch`. */
  readonly fetch = async (_url: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    init.signal?.throwIfAborted();
    if (this.down) throw new TypeError('Failed to fetch');
    const gate = this.gate;
    this.gate = null;
    gate?.arrived();
    await gate?.open;
    const sent = JSON.parse(String(init.body)) as Body;
    const reply = this.handle(new Headers(init.headers).get('Authorization'), sent);
    if (this.loseAnswers > 0) {
      this.loseAnswers--;
      throw new TypeError('Failed to fetch');
    }
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: reply.headers });
  };
}
