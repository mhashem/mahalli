import type { ShopEvent, User } from '../../src/domain/events.ts';
import { Waiting } from '../../src/domain/waiting.ts';

interface Body {
  events: ShopEvent[];
  after: number;
  afterMark: string | null;
  pending: number;
  version: string;
}
interface Branch {
  log: { seq: number; mark: string; event: ShopEvent }[];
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
  /** Kinds of event that came after this server's release. */
  unknown: string[] = [];
  /** Its time is too far ahead for now. */
  ahead: (e: ShopEvent) => boolean = () => false;

  /** Which device made an event: an undone is for the same one, or for one that is revoked. */
  private readonly makers = new Map<string, string>();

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
    log.push({ seq: log.length + 1, mark: crypto.randomUUID(), event }); // a new mark each time it is stored
  }

  /** Puts back a backup from when the branch had `length` events. */
  restore(length: number, branchId = 'b1'): void {
    this.branch(branchId).log.splice(length);
  }

  handle(authorization: string | null, body: Body): Reply {
    const reply = this.replies.shift();
    if (reply) return reply;
    const token = authorization?.replace('Bearer ', '') ?? '';
    const id = this.tokens.get(token);
    if (!id) return refuse(401, 'unauthorized');
    if (body.events.length > 500) return refuse(400, 'bad_request');
    this.calls.push(body);
    const last = this.branch(id).log[body.after - 1]?.mark ?? null;
    if (body.after > 0 && last !== body.afterMark) return refuse(409, 'log_changed');
    return { status: 200, body: this.sync(id, token, body) };
  }

  private mayTakeBack(token: string, eventId: string): boolean {
    const maker = this.makers.get(eventId);
    return maker !== undefined && (maker === token || !this.tokens.has(maker));
  }

  private sync(id: string, token: string, body: Body) {
    const { log, sent } = this.branch(id);
    const known = new Set(log.map((x) => x.event.id));
    const accepted: string[] = [];
    const rejected: { id: string; reason: string }[] = [];
    const retry: string[] = [];
    const waiting = new Waiting();
    for (const event of body.events) {
      sent.set(event.id, (sent.get(event.id) ?? 0) + 1);
      if (this.ahead(event) || waiting.holds(event)) {
        retry.push(event.id);
        waiting.add(event);
        continue;
      }
      if (this.unknown.includes(event.type)) {
        rejected.push({
          id: event.id,
          reason: `shape: unknown variant \`${event.type}\`, expected one of ...`,
        });
        continue;
      }
      const foreign = event.type === 'undone' && !this.mayTakeBack(token, event.eventId);
      if (this.bad(event) || foreign) {
        rejected.push({ id: event.id, reason: 'bad' });
        continue;
      }
      if (!known.has(event.id)) {
        this.add(event, id);
        this.makers.set(event.id, token);
      }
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
