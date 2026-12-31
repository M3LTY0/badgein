// Saves this device's profile, badge and connections to the LinkedIn account it's signed in with, and brings them
// back on another device. Tables and rules: supabase/migrations/0003_accounts.sql.
//
// The device's own copy (localStorage) stays the working one, so everything keeps working offline. SYNC_KEY remembers
// what the account held at the last contact. Comparing that with the device shows what changed here, and comparing it
// with the account shows what changed on another device, so both sets of changes survive (field by field).
//
// Only devices with a SYNC_KEY record sync. A LinkedIn session alone isn't enough: makers sign in at /maker too.
import type { User } from "@supabase/supabase-js";
import { ACCOUNT_KEY, loadAccount, type Role } from "../AccountContext";
import { changeConnections, loadConnections, type Connection, type RecruitmentStatus } from "../ConnectionsContext";
import { loadProfile, updateProfile } from "../ProfileContext";
import { attendeeSecret, saveAttendeeSecret } from "./badgeInbox";
import { normalizeLinkedin } from "./badgeLink";
import { readItem, removeItem, writeItem } from "./deviceStore";
import { hasEmployerBadge, loadEmployerBadge, newId, newSecret, saveEmployerBadge } from "./employerBadge";
import { supabase } from "./supabase";

export const SYNC_KEY = "badgein.sync";

type ProfileRow = {
  role: Role; name: string; linkedin: string;
  program: string; skills: string[]; certs: string[]; resume_name: string;
  share_resume: boolean; share_certs: boolean; share_linkedin: boolean;
  org: string; job_title: string; hiring: string[];
};
type BadgeRow = { badge_id: string; inbox_secret: string };
type ConnectionRow = {
  badge_id: string; kind: "attendee" | "employer"; name: string; program: string; org: string;
  skills: string[]; certs: string[]; resume_name: string; linkedin: string;
  status: string | null; notes: string | null; scanned_you: boolean; saved_at: string;
};
/** `profile`, `badge` and `rows` are the account as last seen. `removed`: connections deleted here, not yet there. */
type SyncState = { userId: string; profile: ProfileRow | null; badge: BadgeRow | null; rows: Record<string, ConnectionRow>; removed: string[] };

/**
 * saved: everything on this device is in the account. unsaved: some of it isn't yet (offline, or something went
 * wrong). signed-out: the LinkedIn session ended, so nothing can be saved until they sign in again.
 */
export type SyncResult = "saved" | "unsaved" | "signed-out";

// ---- The sync record ----

export function parseSync(raw: string | null): SyncState | null {
  try {
    const s = JSON.parse(raw ?? "null");
    if (!s || typeof s !== "object" || typeof s.userId !== "string") return null;
    return { userId: s.userId, profile: s.profile ?? null, badge: s.badge ?? null, rows: s.rows ?? {}, removed: Array.isArray(s.removed) ? s.removed : [] };
  } catch {
    return null;
  }
}
const loadSync = () => parseSync(readItem(SYNC_KEY));

/** Change the record. False if this device was signed out, or handed to someone else, in the meantime. */
function changeSync(userId: string, change: (s: SyncState) => SyncState): boolean {
  const s = loadSync();
  if (s?.userId !== userId) return false;
  writeItem(SYNC_KEY, JSON.stringify(change(s)));
  return true;
}

/** From now on this device saves to this account. */
export const startSync = (userId: string) =>
  writeItem(SYNC_KEY, JSON.stringify({ userId, profile: null, badge: null, rows: {}, removed: [] } satisfies SyncState));

/** Someone took this connection off their list: take it off the account too, rather than bringing it back. */
export function noteRemoved(id: string) {
  const s = loadSync();
  if (s) changeSync(s.userId, () => ({ ...s, removed: [...s.removed.filter((x) => x !== id), id] }));
}

// ---- Rows, in one exact form so that comparing them only finds real differences ----

/** Postgres rejects NUL and half-emoji (left behind when text is cut), and counts characters, not UTF-16 units. */
const clean = (v: unknown, max = 200) =>
  Array.from((typeof v === "string" ? v : "").replace(/\0|\p{Surrogate}/gu, "")).slice(0, max).join("");
const cleanList = (v: unknown) => (Array.isArray(v) ? v : []).slice(0, 30).map((x) => clean(x));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const STATUSES: string[] = ["New", "Interested", "Follow up", "Not interested"] satisfies RecruitmentStatus[];
/** Badges are untrusted, so an odd id is possible. The account can't hold it: it stays on this device. */
const canSave = (id: string) => /^[A-Za-z0-9_-]{1,64}$/.test(id);

function toRow(c: Connection): ConnectionRow {
  const at = new Date(c.savedAt);
  return {
    badge_id: c.id,
    kind: c.kind === "employer" ? "employer" : "attendee",
    name: clean(c.name), program: clean(c.program), org: clean(c.org),
    skills: cleanList(c.skills), certs: cleanList(c.certs),
    resume_name: clean(c.resume), linkedin: clean(c.linkedin, 400),
    status: c.status && STATUSES.includes(c.status) ? c.status : null,
    notes: clean(c.notes, 5000) || null,
    scanned_you: !!c.scannedYou,
    saved_at: (Number.isFinite(at.getTime()) ? at : new Date(0)).toISOString(),
  };
}

function fromRow(r: ConnectionRow): Connection {
  return {
    id: r.badge_id, name: r.name, program: r.program, skills: r.skills, certs: r.certs, resume: r.resume_name, linkedin: r.linkedin,
    ...(r.kind === "employer" ? { kind: "employer" as const, org: r.org } : {}),
    savedAt: Date.parse(r.saved_at),
    ...(r.status && STATUSES.includes(r.status) ? { status: r.status as RecruitmentStatus } : {}),
    ...(r.notes ? { notes: r.notes } : {}),
    ...(r.scanned_you ? { scannedYou: true } : {}),
  };
}

/** This device's profile as a row. What this device doesn't hold is taken from the account as last seen. */
function profileToRow(seen: ProfileRow | null): ProfileRow | null {
  const account = loadAccount();
  if (!account) return null;
  const p = loadProfile();
  const b = hasEmployerBadge() ? loadEmployerBadge() : null;
  const employer = account.role === "employer";
  return {
    role: account.role,
    name: clean((!employer && p.name.trim()) || account.name),
    linkedin: normalizeLinkedin((employer && b ? b.linkedin : p.linkedin) ?? ""),
    program: clean(p.program), skills: cleanList(p.skills), certs: cleanList(p.certs), resume_name: clean(p.resume),
    share_resume: p.share.resume, share_certs: p.share.certs, share_linkedin: p.share.linkedin,
    org: employer ? clean(account.org) : seen?.org ?? "",
    job_title: b ? clean(b.title) : seen?.job_title ?? "",
    hiring: b ? cleanList(b.hiring) : seen?.hiring ?? [],
  };
}

const pick = <T extends object>(row: T, keys: (keyof T)[]) => Object.fromEntries(keys.map((k) => [k, row[k]])) as T;
const PROFILE_FIELDS: (keyof ProfileRow)[] = [
  "role", "name", "linkedin", "program", "skills", "certs", "resume_name", "share_resume", "share_certs", "share_linkedin", "org", "job_title", "hiring",
];
const CONNECTION_FIELDS: (keyof ConnectionRow)[] = [
  "badge_id", "kind", "name", "program", "org", "skills", "certs", "resume_name", "linkedin", "status", "notes", "scanned_you", "saved_at",
];

const isEmpty = (v: unknown) => v === "" || v === null || (Array.isArray(v) && !v.length);

/** What was changed here since the last contact wins; everything else is as the account has it. */
function merge<T extends object>(seen: T, here: T, account: T): T {
  const out = { ...account };
  for (const k of Object.keys(account) as (keyof T)[]) if (!same(here[k], seen[k])) out[k] = here[k];
  return out;
}

/** First contact between a device that was already in use and an account that already has a profile. */
const mergeFirstProfile = (here: ProfileRow, account: ProfileRow): ProfileRow => {
  const out = { ...account };
  for (const k of PROFILE_FIELDS) if (isEmpty(account[k])) Object.assign(out, { [k]: here[k] });
  return { ...out, role: here.role }; // the role they're using right now
};

const mergeFirstConnection = (here: ConnectionRow, account: ConnectionRow): ConnectionRow => ({
  ...here,
  status: here.status ?? account.status,
  notes: here.notes && account.notes && here.notes !== account.notes ? clean(`${account.notes}\n${here.notes}`, 5000) : here.notes ?? account.notes,
  scanned_you: here.scanned_you || account.scanned_you,
  saved_at: here.saved_at < account.saved_at ? here.saved_at : account.saved_at,
});

// ---- Putting the account's data on this device ----

function putBadgeHere(b: BadgeRow, row: ProfileRow) {
  if (loadProfile().id !== b.badge_id) updateProfile({ id: b.badge_id });
  if (attendeeSecret(b.badge_id) !== b.inbox_secret) saveAttendeeSecret(b.badge_id, b.inbox_secret);
  const mine = hasEmployerBadge() ? loadEmployerBadge() : { ...loadEmployerBadge(), title: row.job_title, linkedin: row.linkedin, hiring: row.hiring };
  if (!hasEmployerBadge() || mine.id !== b.badge_id || mine.secret !== b.inbox_secret)
    saveEmployerBadge({ ...mine, id: b.badge_id, secret: b.inbox_secret });
}

/** Write only what differs, so text someone is halfway through typing isn't tidied up under them. */
function putProfileHere(row: ProfileRow, here: ProfileRow | null, createdAt = Date.now()) {
  const changed = (...keys: (keyof ProfileRow)[]) => !here || keys.some((k) => !same(row[k], here[k]));
  if (changed("name", "program", "skills", "certs", "resume_name", "linkedin", "share_resume", "share_certs", "share_linkedin")) {
    const p = loadProfile();
    const next = <T,>(key: keyof ProfileRow, value: T, current: T) => (changed(key) ? value : current);
    updateProfile({
      name: next("name", row.name, p.name),
      program: next("program", row.program, p.program),
      skills: next("skills", row.skills, p.skills),
      certs: next("certs", row.certs, p.certs),
      resume: next("resume_name", row.resume_name, p.resume),
      linkedin: next("linkedin", row.linkedin, p.linkedin),
      share: { resume: row.share_resume, certs: row.share_certs, linkedin: row.share_linkedin },
    });
  }
  if (hasEmployerBadge() && changed("job_title", "hiring", "linkedin")) {
    const b = loadEmployerBadge();
    saveEmployerBadge({
      ...b,
      title: changed("job_title") ? row.job_title : b.title,
      hiring: changed("hiring") ? row.hiring : b.hiring,
      linkedin: changed("linkedin") ? row.linkedin : b.linkedin,
    });
  }
  if (changed("role", "name", "org"))
    writeItem(ACCOUNT_KEY, JSON.stringify({ role: row.role, name: row.name, org: row.org, createdAt: loadAccount()?.createdAt ?? createdAt }));
}

function mergeConnections(rows: Map<string, ConnectionRow>, state: SyncState) {
  changeConnections((list) => {
    const out: Connection[] = [];
    const here = new Set(list.map((c) => c.id));
    for (const c of list) {
      const account = rows.get(c.id);
      const seen = state.rows[c.id];
      const row = toRow(c);
      if (account) {
        const merged = seen ? merge(seen, row, account) : mergeFirstConnection(row, account);
        out.push(same(merged, row) ? c : fromRow(merged));
      } else if (!seen || !same(seen, row)) out.push(c); // new here, or changed here after being removed elsewhere
    }
    const added = [...rows.values()].filter((r) => !here.has(r.badge_id) && !state.removed.includes(r.badge_id)).map(fromRow);
    return added.length ? [...out, ...added].sort((a, b) => b.savedAt - a.savedAt) : out;
  });
}

// ---- Talking to the account ----

const PAGE = 1000; // Supabase returns at most this many rows at a time

async function fetchAccount(userId: string) {
  const [profile, badge] = await Promise.all([
    supabase.from("accounts").select(PROFILE_FIELDS.join(",")).eq("user_id", userId).maybeSingle(),
    supabase.from("badges").select("badge_id,inbox_secret").eq("user_id", userId).maybeSingle(),
  ]);
  if (profile.error || badge.error) throw profile.error ?? badge.error;
  const rows = new Map<string, ConnectionRow>();
  for (let from = 0; profile.data; from += PAGE) {
    const { data, error } = await supabase
      .from("connections").select(CONNECTION_FIELDS.join(",")).eq("user_id", userId).order("badge_id").range(from, from + PAGE - 1);
    if (error) throw error;
    for (const r of data as unknown as ConnectionRow[])
      rows.set(r.badge_id, { ...pick(r, CONNECTION_FIELDS), saved_at: new Date(r.saved_at).toISOString() });
    if (data.length < PAGE) break;
  }
  return {
    profile: profile.data ? pick(profile.data as unknown as ProfileRow, PROFILE_FIELDS) : null,
    badge: badge.data as BadgeRow | null,
    rows,
  };
}

/** Bring in what the account has. False if the account's data was deleted, which also stops this device syncing. */
async function pull(userId: string): Promise<boolean> {
  const got = await fetchAccount(userId);
  const state = loadSync();
  if (state?.userId !== userId) return false;
  if (!got.profile) {
    if (!state.profile) return true; // a new account: push() fills it
    await forgetAccount(); // deleted on another device: don't upload it all again
    return false;
  }
  const here = profileToRow(state.profile);
  const merged = !here ? got.profile : state.profile ? merge(state.profile, here, got.profile) : mergeFirstProfile(here, got.profile);
  if (got.badge) putBadgeHere(got.badge, merged);
  putProfileHere(merged, here);
  mergeConnections(got.rows, state);
  return changeSync(userId, (s) => ({
    ...s,
    profile: got.profile,
    badge: got.badge,
    rows: Object.fromEntries(got.rows),
    removed: s.removed.filter((id) => got.rows.has(id)),
  }));
}

function connectionChanges(state: SyncState) {
  const list = loadConnections().filter((c) => canSave(c.id));
  const here = new Set(list.map((c) => c.id));
  const changed = list.map(toRow).filter((r) => !same(r, state.rows[r.badge_id]));
  return { changed, removed: state.removed.filter((id) => !here.has(id)) };
}

/** Is there anything on this device that the account doesn't have yet? */
export function hasUnsaved(): boolean {
  const state = loadSync();
  if (!state || !loadAccount()) return false;
  const { changed, removed } = connectionChanges(state);
  return !state.badge || !same(profileToRow(state.profile), state.profile) || changed.length > 0 || removed.length > 0;
}

/** The account's rows are gone (it was deleted), so there is nothing to save to. */
class AccountGone extends Error {}

/** Stop saving to an account that was deleted. Its old sign-in goes too, or Save would keep trying the deleted one. */
async function forgetAccount() {
  removeItem(SYNC_KEY);
  await supabase.auth.signOut({ scope: "local" }).catch(() => {});
}

async function pushBadge(userId: string, row: ProfileRow) {
  const employer = row.role === "employer";
  for (let attempt = 0; ; attempt++) {
    const b = employer ? loadEmployerBadge() : null;
    const id = b?.id ?? loadProfile().id;
    const mine: BadgeRow = { badge_id: id, inbox_secret: b?.secret ?? attendeeSecret(id) };
    const { error } = await supabase.from("badges").insert({ user_id: userId, ...mine });
    if (!error) {
      if (changeSync(userId, (s) => ({ ...s, badge: mine }))) putBadgeHere(mine, row);
      return;
    }
    // Someone else holds this badge id: get a new one. (Also 23505 if another device just saved this account's badge:
    // then the second try fails too, and the next pull brings that badge in.)
    if (attempt > 0 || (error.code !== "42501" && error.code !== "23505")) throw error;
    const fresh = { id: newId(), secret: newSecret() };
    if (loadSync()?.userId !== userId) return;
    if (b) saveEmployerBadge({ ...b, ...fresh });
    else {
      updateProfile({ id: fresh.id });
      saveAttendeeSecret(fresh.id, fresh.secret);
    }
  }
}

/** Save what changed on this device since the last contact. */
async function push(userId: string) {
  let state = loadSync();
  if (state?.userId !== userId) return;
  const row = profileToRow(state.profile);
  if (!row) return;

  if (!state.profile) {
    const { error } = await supabase.from("accounts").insert({ user_id: userId, ...row });
    if (error?.code === "23503") throw new AccountGone(); // the sign-in itself was deleted
    if (error) throw error;
  } else {
    const seen = state.profile;
    const keys = PROFILE_FIELDS.filter((k) => !same(row[k], seen[k]));
    if (keys.length) {
      const { data, error } = await supabase.from("accounts").update(pick(row, keys)).eq("user_id", userId).select("user_id");
      if (error) throw error;
      if (!data.length) throw new AccountGone();
    }
  }
  if (!changeSync(userId, (s) => ({ ...s, profile: row }))) return;
  if (!state.badge) await pushBadge(userId, row);

  state = loadSync();
  if (state?.userId !== userId) return;
  const { changed, removed } = connectionChanges(state);

  // Status and notes are only sent when they changed here, so an older copy can't undo another device's.
  const groups = new Map<string, ConnectionRow[]>();
  for (const r of changed) {
    const seen = state.rows[r.badge_id];
    const skip = (["status", "notes"] as const).filter((k) => same(r[k], seen?.[k] ?? null));
    groups.set(skip.join(), [...(groups.get(skip.join()) ?? []), r]);
  }
  for (const [skip, rows] of groups) {
    const keys = CONNECTION_FIELDS.filter((k) => !skip.split(",").includes(k));
    for (let i = 0; i < rows.length; i += 200) {
      const batch = rows.slice(i, i + 200);
      const { error } = await supabase
        .from("connections").upsert(batch.map((r) => ({ user_id: userId, ...pick(r, keys) })), { onConflict: "user_id,badge_id" });
      if (error?.code === "23503") throw new AccountGone();
      if (error) throw error;
      const saved = Object.fromEntries(batch.map((r) => [r.badge_id, r]));
      if (!changeSync(userId, (s) => ({ ...s, rows: { ...s.rows, ...saved } }))) return;
    }
  }
  for (let i = 0; i < removed.length; i += 100) {
    const batch = removed.slice(i, i + 100);
    const { error } = await supabase.from("connections").delete().eq("user_id", userId).in("badge_id", batch);
    if (error) throw error;
    const kept = changeSync(userId, (s) => ({
      ...s,
      rows: Object.fromEntries(Object.entries(s.rows).filter(([id]) => !batch.includes(id))),
      removed: s.removed.filter((id) => !batch.includes(id)),
    }));
    if (!kept) return;
  }
}

async function sessionUser(): Promise<User | null> {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error; // offline with an expired session: not the same as signed out
  return data.session?.user ?? null;
}

let queue: Promise<unknown> = Promise.resolve();
/**
 * Save this device's changes. With `full`, first bring in what changed on other devices. One at a time. Null if this
 * device isn't linked to an account.
 */
export function syncNow({ full }: { full: boolean }): Promise<SyncResult | null> {
  const run = async (): Promise<SyncResult | null> => {
    const state = loadSync();
    if (!state) return null;
    try {
      if (!full && !hasUnsaved()) return "saved";
      const user = await sessionUser();
      if (user?.id !== state.userId) return "signed-out";
      // Until the account has been read once, don't save over it.
      if (full || !state.profile) if (!(await pull(state.userId))) return loadSync() ? "unsaved" : null;
      await push(state.userId);
      return hasUnsaved() ? "unsaved" : "saved";
    } catch (e) {
      if (e instanceof AccountGone) {
        if (loadSync()?.userId === state.userId) await forgetAccount();
        return null;
      }
      console.warn("Couldn't save to the account", e);
      return "unsaved";
    }
  };
  const result = queue.then(run, run);
  queue = result;
  return result;
}

export type LinkResult =
  /** This device now saves to the account. */
  | { kind: "linked" }
  /** Signed in, but there's no profile to bring back: they still have to say who they are. `failed`: couldn't check. */
  | { kind: "new"; userId: string; name: string; failed: boolean } // startSync() once they have
  /** What's on this device belongs to a different LinkedIn account. */
  | { kind: "other-account" }
  | { kind: "not-signed-in" };

/** Connect this device to the LinkedIn account that just signed in. */
export async function linkDevice(): Promise<LinkResult> {
  const user = await sessionUser().catch(() => null);
  if (!user) return { kind: "not-signed-in" };
  const state = loadSync();
  if (state && state.userId !== user.id) return { kind: "other-account" };
  if (!state) startSync(user.id);
  const result = await syncNow({ full: true });
  if (loadAccount()) return { kind: "linked" };
  // Not linked until they've made a profile, so the next person on a shared device can't end up in this account.
  if (!state) removeItem(SYNC_KEY);
  const name = clean(user.user_metadata?.name ?? "", 80);
  return { kind: "new", userId: user.id, name, failed: result === "unsaved" };
}
