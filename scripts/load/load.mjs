// Opens shops, links their tills and lets all tills sell and sync at once. run.sh starts it.
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import http from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    url: { type: "string" },
    server: { type: "string" },
    database: { type: "string" },
    seconds: { type: "string" },
    tills: { type: "string" },
    every: { type: "string" },
  },
});
const [seconds, tills, every] = [values.seconds, values.tills, values.every].map(Number);
const TILLS_IN_A_BRANCH = 2;
const RATE = 89_500;
const agent = new http.Agent({ keepAlive: true, maxSockets: tills });

/** Gives the status, the headers and the text of the answer, or a status of 0 and why there is none. */
function call(method, path, headers, body) {
  return new Promise((done) => {
    const text = JSON.stringify(body);
    const all = {
      "x-mahalli": "1",
      "content-type": "application/json",
      "content-length": Buffer.byteLength(text),
      ...headers,
    };
    const lost = (error) => done({ status: 0, text: String(error.code ?? error) });
    const request = http.request(`${values.url}/api/v1${path}`, { method, headers: all, agent }, (reply) => {
      const parts = [];
      reply.on("data", (part) => parts.push(part));
      reply.on("error", lost);
      reply.on("end", () =>
        done({ status: reply.statusCode, headers: reply.headers, text: Buffer.concat(parts).toString() }),
      );
    });
    request.on("error", lost);
    request.end(text);
  });
}

async function must(method, path, headers, body) {
  const reply = await call(method, path, headers, body);
  if (reply.status !== 201) throw new Error(`${path}: ${reply.status} ${reply.text}`);
  return { ...JSON.parse(reply.text), cookie: reply.headers["set-cookie"]?.[0].split(";")[0] };
}

async function isReady() {
  for (let n = 0; n < 200; n += 1) {
    const reply = await call("GET", "/me", {}, {});
    if (reply.status === 401) return;
    await sleep(100);
  }
  throw new Error("the server never got ready");
}

/** One account with one branch, and its tills. */
async function openShop(n) {
  const branch = { name: "one", area: "", rate: RATE, openU: 10_000, openL: 0 };
  const phone = `03 ${String(100_000 + n)}`;
  const owner = { account: `load ${n}`, name: "owner", phone, password: randomBytes(12).toString("hex"), branch };
  // Each shop signs up from an address of its own: one address may do it only 30 times.
  const address = { "x-forwarded-for": `198.18.${n >> 8}.${n & 255}` };
  const me = await must("POST", "/signup", address, owner);
  const linked = [];
  for (let t = 1; t <= TILLS_IN_A_BRANCH; t += 1) {
    const path = `/branches/${me.branches[0].id}/devices`;
    const { token } = await must("POST", path, { cookie: me.cookie }, { name: `till ${t}` });
    linked.push({ by: me.user.id, headers: { authorization: `Bearer ${token}` }, after: 0, mark: null, no: 0 });
  }
  return linked;
}

/** A sale of three lines for 5.00 dollars. */
function sale(till) {
  till.no += 1;
  const line = (n, qty, price) => ({ itemId: `i${n}`, name: `item ${n}`, qty, price, cost: price - 20 });
  return {
    id: randomUUID(),
    at: Date.now(),
    by: till.by,
    type: "sold",
    saleId: randomUUID(),
    no: till.no,
    lines: [line(1 + (till.no % 40), 2, 100), line(50, 1, 125), line(51, 1, 175)],
    discount: 0,
    total: 500,
    rate: RATE,
    pay: "usd",
    customerId: null,
    paidU: 500,
    paidL: 0,
    backU: 0,
    backL: 0,
  };
}

const times = [];
const wrong = new Map();
let sent = 0;

function count(what) {
  wrong.set(what, (wrong.get(what) ?? 0) + 1);
}

async function sync(till, events) {
  const body = { events, after: till.after, afterMark: till.mark, pending: 0, version: "load" };
  const start = performance.now();
  const reply = await call("POST", "/sync", till.headers, body);
  times.push(performance.now() - start);
  if (reply.status !== 200) return count(reply.status || reply.text);
  const answer = JSON.parse(reply.text);
  if (answer.accepted.length !== events.length) return count("not accepted");
  const last = answer.events.at(-1);
  if (last) [till.after, till.mark] = [last.seq, last.mark];
  sent += events.length;
}

/** Sells and syncs until the end. An answer that is late does not make the next sync wait longer. */
async function work(till, first, end) {
  for (let next = first; next < end; next = Math.max(next + every, performance.now())) {
    await sleep(Math.max(0, next - performance.now()));
    await sync(till, [sale(till)]);
  }
}

/** Seconds of processor time that these processes used. The kernel counts in hundredths. */
function cpu(pids) {
  const used = (pid) => {
    try {
      const fields = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" ");
      return (Number(fields[11]) + Number(fields[12])) / 100;
    } catch {
      return 0;
    }
  };
  return pids.reduce((sum, pid) => sum + used(pid), 0);
}

/** The processes of PostgreSQL that serve our database. */
function backends() {
  return readdirSync("/proc").filter((pid) => {
    try {
      return /^\d+$/.test(pid) && readFileSync(`/proc/${pid}/cmdline`, "utf8").includes(` ${values.database} `);
    } catch {
      return false;
    }
  });
}

function peakMegabytes(pid) {
  return Math.round(Number(/VmHWM:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, "utf8"))[1]) / 1024);
}

function report(took, used) {
  times.sort((a, b) => a - b);
  const at = (pct) => times[Math.min(times.length - 1, Math.ceil((times.length * pct) / 100) - 1)].toFixed(1);
  const errors = [...wrong].map(([what, n]) => `${n} x ${what}`).join(", ") || "none";
  const share = (s) => `${((100 * s) / took).toFixed(0)}% of a core`;
  console.log(`${tills} tills in ${tills / TILLS_IN_A_BRANCH} shops, a sale and a sync every ${every} ms, ${took.toFixed(0)} s`);
  console.log(`Syncs: ${times.length}, ${(times.length / took).toFixed(0)} a second`);
  console.log(`p50 ${at(50)} ms, p95 ${at(95)} ms, p99 ${at(99)} ms, slowest ${at(100)} ms`);
  console.log(`Errors: ${errors}`);
  console.log(`Processor: server ${share(used.server)}, PostgreSQL ${share(used.database)}, this script ${share(used.script)}`);
  console.log(`Memory: the server used at most ${peakMegabytes(values.server)} MB`);
  console.log(`Sales sent: ${sent}`);
}

await isReady();
const all = [];
for (let n = 0; n < tills / TILLS_IN_A_BRANCH; n += 1) all.push(...(await openShop(n)));
await Promise.all(all.map((till) => sync(till, [])));
times.length = 0;

const usage = (pids) => ({ server: cpu([values.server]), database: cpu(pids), script: cpu([process.pid]) });
// The pool keeps its connections while they are in use, so these are the ones that do the work.
const pids = backends();
const before = usage(pids);
const start = performance.now();
const spread = every || 1000;
await Promise.all(all.map((till, n) => work(till, start + (n * spread) / all.length, start + seconds * 1000)));
const took = (performance.now() - start) / 1000;
const after = usage(pids);
report(took, Object.fromEntries(Object.entries(after).map(([who, s]) => [who, s - before[who]])));
agent.destroy();
if (wrong.size > 0) process.exitCode = 1;
