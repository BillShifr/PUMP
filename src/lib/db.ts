import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

pg.types.setTypeParser(1082, (value) => value);
import { hashPassword } from "./passwords";
import { DEMO_ORG } from "./ferzl/fixture";

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
const published = (process.env.CURSOR_APP_ID?.trim() ?? "") !== "";
const cache = globalThis as unknown as {
  dbPool?: pg.Pool;
  dbLocal?: Promise<PGlite>;
  ferzlReady?: Promise<void>;
};

const DEMO_USERS = [
  ["admin", "Klinika-Admin-1", "Администратор поликлиники", "admin"],
  ["registrar", "Klinika-Reg-1", "Регистратура", "operator"],
  ["viewer", "Klinika-View-1", "Просмотр прикрепления", "viewer"],
] as const;

export async function query<T extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  values: unknown[] = [],
): Promise<T[]> {
  if (databaseUrl !== "") {
    cache.dbPool ??= new pg.Pool({ connectionString: databaseUrl, max: 5 });
    return (await cache.dbPool.query(text, values)).rows as T[];
  }
  const building =
    process.env.npm_lifecycle_event === "build" ||
    process.env.NEXT_PHASE === "phase-production-build";
  if (published && !building) {
    throw new Error("DATABASE_URL is not set: declare the database in cursor-app.json and publish again");
  }
  cache.dbLocal ??= startLocal().catch((error: unknown) => {
    cache.dbLocal = undefined;
    throw error;
  });
  return (await (await cache.dbLocal).query<T>(text, values)).rows;
}

async function startLocal(): Promise<PGlite> {
  const db = new PGlite(process.env.NODE_ENV === "production" ? undefined : ".pglite");
  try {
    await db.exec("create table if not exists schema_migrations (name text primary key)");
    const done = new Set(
      (await db.query<{ name: string }>("select name from schema_migrations")).rows.map((row) => row.name),
    );
    const files = (await readdir("migrations").catch(() => [])).filter((file) => file.endsWith(".sql")).sort();
    for (const file of files.filter((name) => !done.has(name))) {
      const migration = await readFile(`migrations/${file}`, "utf8");
      await db.transaction(async (tx) => {
        await tx.exec(migration);
        await tx.query("insert into schema_migrations (name) values ($1)", [file]);
      });
    }
    return db;
  } catch (error) {
    await db.close().catch(() => undefined);
    throw error;
  }
}

export async function one<T extends Record<string, unknown>>(
  text: string,
  values: unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(text, values);
  return rows[0] ?? null;
}

export async function ensureDb(): Promise<void> {
  if (!cache.ferzlReady) {
    cache.ferzlReady = (async () => {
      await seedOrganization();
      const { seedDemoIfEmpty } = await import("./registry");
      await seedDemoIfEmpty();
    })().catch((error: unknown) => {
      cache.ferzlReady = undefined;
      throw error;
    });
  }
  await cache.ferzlReady;
}

async function seedOrganization(): Promise<void> {
  const existing = await one<{ id: string }>("SELECT id FROM organizations LIMIT 1");
  if (existing) return;
  const orgId = crypto.randomUUID();
  await query(
    `INSERT INTO organizations (id, name, mo_code, mo_oid, ogrn, okato, branch_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [orgId, DEMO_ORG.name, DEMO_ORG.moCode, DEMO_ORG.moOid, DEMO_ORG.ogrn, DEMO_ORG.okato, DEMO_ORG.branchId],
  );
  for (const [login, password, fullName, role] of DEMO_USERS) {
    await query(
      `INSERT INTO users (id, organization_id, login, password_hash, full_name, role)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [crypto.randomUUID(), orgId, login, hashPassword(password), fullName, role],
    );
  }
}

export const DEMO_PASSWORD_NOTE = DEMO_USERS.map(([login, password, fullName, role]) => ({
  login,
  password,
  fullName,
  role,
}));
