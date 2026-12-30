// The rules in supabase/*.sql, checked on a real Postgres in memory.
import { Database } from "../support/database";
import { expect, test } from "../support/fixtures";

const SECRET = "a".repeat(64);
const OTHER = "b".repeat(64);
const inbox = { inbox_id: "rosa1234", inbox_secret: SECRET };
const send = (scanner_id: string, badge_payload = "eyJ9") => ({ inbox_id: "rosa1234", scanner_id, badge_payload });

test("the SQL files can be run again safely", async ({ db }) => {
  await db.rpc(null, "register_recruiter_inbox", inbox);
  for (const f of Database.files()) await db.runFile(f);
  expect(await db.rpc(null, "register_recruiter_inbox", inbox)).toBe(true);
});

for (const file of Database.checks()) {
  test(`${file} passes`, async ({ db }) => db.runFile(file));
}

test("no table can be read or written directly", async ({ db }) => {
  const user = await db.addUser({ maker: true });
  await db.rpc(null, "register_recruiter_inbox", inbox);
  await db.rpc(null, "send_to_recruiter", send("maya1234"));
  await db.rpc(user, "create_sticker_badge", { payload: "eyJ9" });
  for (const table of ["recruiter_inboxes", "recruiter_scans", "badge_makers", "sticker_badges"]) {
    for (const who of [null, user]) {
      const { rows } = await db.as(who, (tx) => tx.query(`select * from public.${table}`));
      expect(rows, `${table} as ${who ? "signed in" : "signed out"}`).toEqual([]);
    }
  }
  const insert = db.as(user, (tx) => tx.query("insert into public.badge_makers (user_id) values ($1)", [user]));
  await expect(insert).rejects.toThrow(/row-level security/);
});

test.describe("inboxes", () => {
  test("the first secret claims an inbox and only it can read", async ({ db }) => {
    expect(await db.rpc(null, "register_recruiter_inbox", inbox)).toBe(true);
    expect(await db.rpc(null, "register_recruiter_inbox", { ...inbox, inbox_secret: OTHER })).toBe(false);
    expect(await db.rpc(null, "send_to_recruiter", send("maya1234"))).toBe(true);
    expect(await db.rpc(null, "read_recruiter_inbox", inbox)).toMatchObject([{ payload: "eyJ9" }]);
    expect(await db.rpc(null, "read_recruiter_inbox", { ...inbox, inbox_secret: OTHER })).toEqual([]);
  });

  test("scanning twice keeps one entry, with the latest badge", async ({ db }) => {
    await db.rpc(null, "register_recruiter_inbox", inbox);
    await db.rpc(null, "send_to_recruiter", send("maya1234", "old"));
    await db.rpc(null, "send_to_recruiter", send("maya1234", "new"));
    expect(await db.rpc(null, "read_recruiter_inbox", inbox)).toMatchObject([{ payload: "new" }]);
  });

  test("bad badges, short secrets and unknown inboxes are refused", async ({ db }) => {
    expect(await db.rpc(null, "send_to_recruiter", send("maya1234"))).toBe(false); // no inbox yet
    await expect(db.rpc(null, "register_recruiter_inbox", { ...inbox, inbox_secret: "short" })).rejects.toThrow("bad secret");
    await db.rpc(null, "register_recruiter_inbox", inbox);
    await expect(db.rpc(null, "send_to_recruiter", send("maya1234", "<script>"))).rejects.toThrow(/check constraint/);
    await expect(db.rpc(null, "send_to_recruiter", send("maya1234", "x".repeat(8001)))).rejects.toThrow(/check constraint/);
  });

  test("an inbox stops at 2,000 people", async ({ db }) => {
    await db.rpc(null, "register_recruiter_inbox", inbox);
    await db.pg.exec("insert into public.recruiter_scans (badge_id, attendee_id, payload) select 'rosa1234', 'p' || n, 'x' from generate_series(1, 2000) n");
    expect(await db.rpc(null, "send_to_recruiter", send("onemore"))).toBe(false);
    expect(await db.rpc(null, "read_recruiter_inbox", inbox)).toHaveLength(500);
  });
});

test.describe("stickers", () => {
  test("a maker's sticker can be looked up by anyone with its code", async ({ db }) => {
    const code = await db.rpc(await db.addUser({ maker: true }), "create_sticker_badge", { payload: "eyJ9" });
    expect(code).toMatch(/^[0-9a-f]{16}$/);
    expect(await db.rpc(null, "get_sticker_badge", { badge_code: code })).toBe("eyJ9");
    expect(await db.rpc(null, "get_sticker_badge", { badge_code: "0".repeat(16) })).toBeNull();
  });

  test("only approved makers can create one", async ({ db }) => {
    const visitor = await db.addUser();
    expect(await db.rpc(visitor, "is_badge_maker")).toBe(false);
    await expect(db.rpc(visitor, "create_sticker_badge", { payload: "eyJ9" })).rejects.toMatchObject({ code: "42501" });
    await expect(db.rpc(null, "create_sticker_badge", { payload: "eyJ9" })).rejects.toThrow(/permission denied/);
    await expect(db.rpc(null, "is_badge_maker")).rejects.toThrow(/permission denied/);
  });
});
