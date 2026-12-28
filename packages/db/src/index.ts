import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

export interface Sql {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
}

export interface Db extends Sql {
  /** Runs `fn` in one transaction. Concurrent calls never interleave inside one. */
  tx<T>(fn: (sql: Sql) => Promise<T>): Promise<T>;
  exec(text: string): Promise<void>;
  close(): Promise<void>;
}

const DEFAULT_DATA_DIR = fileURLToPath(new URL("../../../.data/pglite", import.meta.url));

/**
 * Connects to `DATABASE_URL` when set. Otherwise runs an embedded Postgres (PGlite) so the
 * app works without Docker. `dataDir: "memory://"` gives a throwaway database for tests.
 */
export async function connect(
  opts: { url?: string; dataDir?: string } = {
    url: process.env.DATABASE_URL,
    dataDir: process.env.BATON_PGLITE_DIR,
  },
): Promise<Db> {
  if (opts.url) return connectPg(opts.url);
  const dataDir = opts.dataDir ?? DEFAULT_DATA_DIR;
  if (!dataDir.includes("://")) mkdirSync(dataDir, { recursive: true });
  const lite = await PGlite.create(dataDir);
  const wrap = (q: Pick<PGlite, "query">): Sql => ({
    query: async <T>(text: string, params?: unknown[]) =>
      (await q.query<T>(text, params as never[])).rows,
  });
  return {
    ...wrap(lite),
    tx: (fn) => lite.transaction((t) => fn(wrap(t))),
    exec: async (text) => {
      await lite.exec(text);
    },
    close: () => lite.close(),
  };
}

function connectPg(url: string): Db {
  const pool = new pg.Pool({ connectionString: url });
  const wrap = (c: pg.Pool | pg.PoolClient): Sql => ({
    query: async <T>(text: string, params?: unknown[]) => (await c.query(text, params)).rows as T[],
  });
  return {
    ...wrap(pool),
    tx: async (fn) => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await fn(wrap(client));
        await client.query("COMMIT");
        return result;
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    },
    exec: async (text) => {
      await pool.query(text);
    },
    close: () => pool.end(),
  };
}

const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations", import.meta.url));

/** Applies every migration file not yet recorded. Safe to run on every start. */
export async function migrate(db: Db): Promise<string[]> {
  await db.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
  );
  const done = new Set(
    (await db.query<{ name: string }>("SELECT name FROM schema_migrations")).map((r) => r.name),
  );
  const applied: string[] = [];
  for (const name of readdirSync(MIGRATIONS_DIR).sort()) {
    if (!name.endsWith(".sql") || done.has(name)) continue;
    const text = readFileSync(`${MIGRATIONS_DIR}/${name}`, "utf8");
    await db.exec(
      `BEGIN;\n${text}\nINSERT INTO schema_migrations (name) VALUES ('${name}');\nCOMMIT;`,
    );
    applied.push(name);
  }
  return applied;
}

export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(9).toString("base64url")}`;
}

export function newToken(prefix: "bat" | "lse" | "inv"): string {
  return `${prefix}_${randomBytes(24).toString("base64url")}`;
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${scryptSync(password, salt, 32).toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  return timingSafeEqual(
    scryptSync(password, Buffer.from(salt, "hex"), 32),
    Buffer.from(hash, "hex"),
  );
}

export { seed } from "./seed.ts";
