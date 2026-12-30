import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite, type Transaction } from "@electric-sql/pglite";

const SQL_DIR = join(import.meta.dirname, "../../supabase");

const sqlIn = (dir: string) =>
  existsSync(join(SQL_DIR, dir)) ? readdirSync(join(SQL_DIR, dir)).filter((f) => f.endsWith(".sql")).sort().map((f) => join(dir, f)) : [];

/** The parts of a Supabase project that our SQL files expect to find already there. */
const SUPABASE_BASE = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text unique);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  -- Storage keeps one row per file. The files themselves are faked in supabase.ts.
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text, unique (bucket_id, name)
  );
  alter table storage.objects enable row level security;
  grant all on storage.objects to anon, authenticated, service_role;
  grant usage on schema auth, public, storage to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  -- Supabase gives the API roles access to everything new in "public"; row level security and explicit revokes are
  -- what hold them back. Same here, so a missing revoke or policy shows up as a failing test.
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

const name = (s: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error(`not a plain SQL name: ${s}`);
  return `"${s}"`;
};

/**
 * A real Postgres (PGlite, in memory, inside the test process) loaded with the files in supabase/. Tests run the same
 * SQL as the live project without going near it. New files are picked up by themselves.
 */
export class Database {
  private constructor(readonly pg: PGlite) {}

  static async create(): Promise<Database> {
    const pg = await PGlite.create();
    await pg.exec(SUPABASE_BASE);
    const db = new Database(pg);
    for (const file of Database.files()) await db.runFile(file);
    return db;
  }

  /** supabase/*.sql, then supabase/migrations/*.sql, each in name order. */
  static files() {
    return ["", "migrations"].flatMap((dir) => sqlIn(dir));
  }

  /** Self-checking scripts in supabase/tests/ that are also written to run with psql. */
  static checks() {
    return sqlIn("tests").filter((f) => f.endsWith("_test.sql"));
  }

  /** Run one of our SQL files as the database owner. Lines starting with a backslash are psql's own, so they're skipped. */
  async runFile(file: string) {
    await this.pg.exec(readFileSync(join(SQL_DIR, file), "utf8").replace(/^\\.*$/gm, ""));
  }

  /** Empty every table, keeping the schema. */
  async reset() {
    const { rows } = await this.pg.query<{ t: string }>(
      "select format('%I.%I', schemaname, tablename) as t from pg_tables where schemaname in ('public', 'auth') or (schemaname, tablename) = ('storage', 'objects')",
    );
    await this.pg.exec(`truncate ${rows.map((r) => r.t).join(", ")} restart identity cascade`);
  }

  /** Run as an API caller: signed out (`userId` null) or signed in. */
  as<T>(userId: string | null, run: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.pg.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [userId ?? ""]);
      await tx.exec(`set local role ${userId ? "authenticated" : "anon"}`);
      return run(tx);
    }) as Promise<T>;
  }

  /** Call a function the way supabase.rpc() does: arguments by name, JSON back. */
  async rpc(userId: string | null, fn: string, args: Record<string, unknown> = {}): Promise<unknown> {
    const { rows: found } = await this.pg.query<{ proretset: boolean }>(
      "select proretset from pg_proc where pronamespace = 'public'::regnamespace and proname = $1",
      [fn],
    );
    if (!found.length) throw Object.assign(new Error(`no function ${fn}`), { code: "PGRST202" });
    const call = `public.${name(fn)}(${Object.keys(args).map((k, i) => `${name(k)} => $${i + 1}`).join(", ")})`;
    const sql = found[0].proretset
      ? `select coalesce(json_agg(r), '[]'::json) as out from ${call} r`
      : `select to_json(${call}) as out`;
    return this.as(userId, async (tx) => (await tx.query<{ out: unknown }>(sql, Object.values(args))).rows[0].out);
  }

  /** The parts of Supabase's table API that the app uses. `query` is the address's query string. */
  async table(userId: string | null, method: string, table: string, query: URLSearchParams, body?: unknown): Promise<unknown> {
    const values: unknown[] = [];
    const bind = (v: unknown) => `$${values.push(v)}`;
    const columns = (list: string) => list.split(",").map((c) => name(c.trim().replace(/^"|"$/g, ""))).join(", ");
    const target = `public.${name(table)}`;
    const where = () => {
      const tests = [...query].flatMap(([column, test]) => {
        if (["select", "order", "offset", "limit", "columns", "on_conflict"].includes(column)) return [];
        if (test.startsWith("eq.")) return [`${name(column)}::text = ${bind(test.slice(3))}`];
        const many = test.match(/^in\.\((.*)\)$/);
        if (many) return [`${name(column)}::text = any(${bind(many[1].split(",").map((v) => v.replace(/^"|"$/g, "")))}::text[])`];
        throw new Error(`filter not faked: ${column}=${test}`);
      });
      return tests.length ? `where ${tests.join(" and ")}` : "";
    };
    const returning = query.get("select") ? `returning ${columns(query.get("select")!)}` : "";
    const rows = `json_populate_recordset(null::${target}, ${method === "GET" || method === "DELETE" ? "null" : `${bind(JSON.stringify([body].flat()))}::json`})`;

    let sql: string;
    if (method === "GET") {
      const order = query.get("order")?.split(".")[0];
      sql = `select ${columns(query.get("select")!)} from ${target} ${where()} ${order ? `order by ${name(order)}` : ""}
        limit ${Math.min(Number(query.get("limit") ?? 1000), 1000)} offset ${Number(query.get("offset") ?? 0)}`;
    } else if (method === "POST") {
      const keys = query.get("columns") ? columns(query.get("columns")!) : Object.keys([body].flat()[0] as object).map(name).join(", ");
      const conflict = query.get("on_conflict");
      const set = keys.split(", ").map((k) => `${k} = excluded.${k}`).join(", ");
      sql = `insert into ${target} (${keys}) select ${keys} from ${rows} ${conflict ? `on conflict (${columns(conflict)}) do update set ${set}` : ""} ${returning}`;
    } else if (method === "PATCH") {
      const keys = Object.keys(body as object).map(name);
      sql = `update ${target} set ${keys.map((k) => `${k} = new.${k}`).join(", ")} from ${rows} new ${where().replace(/"user_id"/g, `${target}."user_id"`)} ${returning.replace(/"user_id"/g, `${target}."user_id"`)}`;
    } else if (method === "DELETE") sql = `delete from ${target} ${where()} ${returning}`;
    else throw new Error(`not faked: ${method}`);
    return this.as(userId, async (tx) => (await tx.query(sql, values)).rows);
  }

  /** Storage's own access checks, done the way it does them: as queries on storage.objects under the caller's policies. */
  async file(userId: string | null, action: "read" | "list" | "write" | "remove", bucket: string, path: string): Promise<string[]> {
    const sql = {
      read: "select name from storage.objects where bucket_id = $1 and name = $2",
      list: "select name from storage.objects where bucket_id = $1 and starts_with(name, $2 || '/')",
      write: "insert into storage.objects (bucket_id, name) values ($1, $2) on conflict (bucket_id, name) do update set name = excluded.name returning name",
      remove: "delete from storage.objects where bucket_id = $1 and name = $2 returning name",
    }[action];
    return this.as(userId, async (tx) => (await tx.query<{ name: string }>(sql, [bucket, path])).rows.map((r) => r.name));
  }

  /** Someone who has signed in with LinkedIn at least once. */
  async addUser({ maker = false } = {}): Promise<string> {
    const id = randomUUID();
    await this.pg.query("insert into auth.users (id, email) values ($1, $2)", [id, `${id}@example.com`]);
    if (maker) await this.pg.query("insert into public.badge_makers (user_id, note) values ($1, 'test')", [id]);
    return id;
  }
}
