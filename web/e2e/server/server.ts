import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const BACKEND = resolve(import.meta.dirname, '../../../backend');
const PROGRAM = resolve(process.env.CARGO_TARGET_DIR ?? `${BACKEND}/target`, 'debug/mahalli');
/** Any database of a user who may make others. */
const DATABASE = process.env.DATABASE_URL ?? 'postgres://mahalli:mahalli@localhost:5432/mahalli';

/** Good for every person a test makes. Made up, so that none is ever in the repository. */
export const PASSWORD = randomBytes(12).toString('hex');

/** Cargo waits for another build of the same folder, and does nothing when there is nothing to do. */
export const build = () => run('cargo', ['build', '--locked', '-p', 'mahalli-server'], { cwd: BACKEND });

const psql = async (database: string, sql: string) => {
  const { stdout } = await run('psql', [database, '-XqAt', '-v', 'ON_ERROR_STOP=1', '-c', sql]);
  return stdout.trim();
};

/** Below the range the system gives to outgoing connections: one of those could take the port before our server does. */
async function freePort(): Promise<number> {
  const port = randomInt(10_000, 32_000);
  const probe = createServer().listen(port, '127.0.0.1');
  const free = await once(probe, 'listening').then(
    () => true,
    () => false,
  );
  if (!free) return freePort();
  probe.close();
  await once(probe, 'close');
  return port;
}

export interface RealServer {
  /** Where the browser goes: this server gives the built app too. */
  url: string;
  /** Runs SQL and gives what `psql` prints, a row a line. For what no route can do: time that passed, a crowd. */
  sql: (text: string) => Promise<string>;
  makeAdmin: (name: string, phone: string) => Promise<void>;
  /** Cuts it, as when the power goes. */
  stop: () => Promise<void>;
  /** On the same port with the same data. */
  start: () => Promise<void>;
  /** Stops everything and drops the database. */
  end: () => Promise<void>;
}

/** The real program on a port and a database of its own. The web app must be built first. `more` are settings of docs/deploy.md. */
export async function realServer(more: Record<string, string> = {}): Promise<RealServer> {
  const name = `mahalli_e2e_${randomUUID().replaceAll('-', '')}`;
  await psql(DATABASE, `create database ${name}`);
  const database = Object.assign(new URL(DATABASE), { pathname: `/${name}` }).href;
  const port = await freePort();
  // `localhost`, not the number: a browser takes our `Secure` cookies there without https
  const url = `http://localhost:${port}`;
  const env = {
    ...process.env,
    DATABASE_URL: database,
    LISTEN: `127.0.0.1:${port}`,
    INTERNAL_LISTEN: `127.0.0.1:${await freePort()}`,
    WEB_DIR: resolve(import.meta.dirname, '../../dist'),
    PUBLIC_URL: url,
    ...more,
  };
  let program: ChildProcess | null = null;

  const start = async () => {
    const started = spawn(PROGRAM, { env });
    program = started;
    let said = '';
    started.stdout.on('data', (d: Buffer) => (said += d));
    started.stderr.on('data', (d: Buffer) => (said += d));
    await ready(url, () => {
      if (started.exitCode !== null) throw new Error(`the server ended:\n${said}`);
    });
  };
  const stop = async () => {
    if (!program || program.exitCode !== null) return;
    program.kill('SIGKILL');
    await once(program, 'exit');
    program = null;
  };

  const end = async () => {
    await stop();
    await psql(DATABASE, `drop database ${name} with (force)`);
  };

  await start().catch(async (why: unknown) => {
    await end();
    throw why;
  });
  return {
    url,
    sql: (text) => psql(database, text),
    makeAdmin: async (who, phone) => {
      const args = ['admin', 'create', '--name', who, '--phone', phone];
      await run(PROGRAM, args, { env: { ...env, MAHALLI_ADMIN_PASSWORD: PASSWORD } });
    },
    stop,
    start,
    end,
  };
}

async function ready(url: string, check: () => void): Promise<void> {
  for (const until = Date.now() + 20_000; Date.now() < until;) {
    check();
    if ((await fetch(`${url}/readyz`).catch(() => null))?.ok) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`the server at ${url} is not ready`);
}
