import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { preview } from 'vite';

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

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, 'close');
  return port;
}

export interface RealServer {
  /** Where the browser goes: the built app, with `/api` of this server behind it. */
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

/** The real program on a port and a database of its own. The web app must be built first. */
export async function realServer(): Promise<RealServer> {
  const name = `mahalli_e2e_${randomUUID().replaceAll('-', '')}`;
  await psql(DATABASE, `create database ${name}`);
  const database = Object.assign(new URL(DATABASE), { pathname: `/${name}` }).href;
  const listen = `127.0.0.1:${await freePort()}`;
  const env = { ...process.env, DATABASE_URL: database, LISTEN: listen };
  let program: ChildProcess | null = null;

  const start = async () => {
    program = spawn(PROGRAM, { env: { ...env, INTERNAL_LISTEN: `127.0.0.1:${await freePort()}` } });
    let said = '';
    program.stdout?.on('data', (d: Buffer) => (said += d));
    program.stderr?.on('data', (d: Buffer) => (said += d));
    await answers(`http://${listen}/api/v1/me`, () => {
      if (program?.exitCode !== null) throw new Error(`the server ended:\n${said}`);
    });
  };
  const stop = async () => {
    if (!program || program.exitCode !== null) return;
    program.kill('SIGKILL');
    await once(program, 'exit');
    program = null;
  };

  await start();
  // an instance of its own, because each server has another address
  const web = await preview({
    configFile: false,
    root: resolve(import.meta.dirname, '../..'),
    logLevel: 'silent',
    preview: { port: await freePort(), strictPort: true, proxy: { '/api': `http://${listen}` } },
  });
  return {
    url: web.resolvedUrls?.local[0]?.replace(/\/$/, '') ?? '',
    sql: (text) => psql(database, text),
    makeAdmin: async (who, phone) => {
      const args = ['admin', 'create', '--name', who, '--phone', phone];
      await run(PROGRAM, args, { env: { ...env, MAHALLI_ADMIN_PASSWORD: PASSWORD } });
    },
    stop,
    start,
    end: async () => {
      await web.close();
      await stop();
      await psql(DATABASE, `drop database ${name} with (force)`);
    },
  };
}

/** Waits until something answers there, whatever it says. */
async function answers(url: string, check: () => void): Promise<void> {
  for (const until = Date.now() + 20_000; Date.now() < until;) {
    check();
    if (await fetch(url).catch(() => null)) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`nothing answers at ${url}`);
}
