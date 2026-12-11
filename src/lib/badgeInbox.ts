// Two-way connections: when someone with an account scans (or taps) a badge, their own badge is sent to that badge's
// owner, who gets them too, marked "Scanned you". The same for everyone: attendee or recruiter, either way round.
// Backed by supabase/recruiter-inbox.sql (the tables kept their first name). Nobody signs in for this: every badge has
// an inbox, and the owner's phone holds a private secret (never in the QR) that is needed to read it.
import type { Account } from "../AccountContext";
import type { ProfileData } from "../ProfileContext";
import { buildShared, decodeShared, encodeShared, type SharedProfile } from "./badgeLink";
import { employerShared, hasEmployerBadge, loadEmployerBadge, newSecret, saveEmployerBadge } from "./employerBadge";
import { supabase } from "./supabase";

/** An attendee's inbox secret (a recruiter's lives on their recruiter badge). Cleared on sign out. */
export const INBOX_KEY = "badgein.inbox";

/**
 * This person's own badge, inbox-wise: where other people's badges arrive (id, secret) and what is sent when they scan
 * someone (payload). Null until there is a badge to send: an attendee without a name, or a recruiter who hasn't made
 * their badge yet (unless `create`, which makes it).
 */
export type MyInbox = { id: string; secret: string; payload: string };

export function myInbox(account: Account | null, profile?: ProfileData, opts: { create?: boolean } = {}): MyInbox | null {
  if (!account) return null;
  if (account.role === "employer") {
    const exists = hasEmployerBadge();
    if (!exists && !opts.create) return null;
    const b = loadEmployerBadge();
    if (!exists) saveEmployerBadge(b); // first scan before opening My badge: make the badge now
    return { id: b.id, secret: b.secret, payload: encodeShared(employerShared(account, b)) };
  }
  if (!profile?.id || !profile.name.trim()) return null;
  return { id: profile.id, secret: attendeeSecret(profile.id), payload: encodeShared(buildShared(profile)) };
}

let memo: { id: string; secret: string } | null = null; // in case storage is blocked
function attendeeSecret(id: string): string {
  if (memo?.id === id) return memo.secret;
  try {
    const o = JSON.parse(localStorage.getItem(INBOX_KEY) ?? "null");
    if (o && o.id === id && typeof o.secret === "string" && o.secret.length >= 20) return (memo = { id, secret: o.secret }).secret;
  } catch {
    /* make a new one */
  }
  memo = { id, secret: newSecret() };
  try {
    localStorage.setItem(INBOX_KEY, JSON.stringify(memo));
  } catch {
    /* storage blocked: the secret lasts until the page closes */
  }
  return memo.secret;
}

/** Claim (or re-confirm) this badge's inbox. False if offline, not set up, or the inbox has another secret. */
export async function registerInbox(id: string, secret: string): Promise<boolean> {
  const { data, error } = await supabase.rpc("register_recruiter_inbox", { inbox_id: id, inbox_secret: secret });
  return !error && data === true;
}

/** Send my badge to the owner of a badge I just opened. False if it didn't go through (offline, or no inbox yet). */
export async function sendMyBadge(toId: string, me: MyInbox): Promise<boolean> {
  if (!toId || toId === me.id) return false;
  const { data, error } = await supabase.rpc("send_to_recruiter", { inbox_id: toId, scanner_id: me.id, badge_payload: me.payload });
  return !error && data === true;
}

export type InboxScan = { shared: SharedProfile; scannedAt: number };

/** Everyone who has scanned this badge, newest first. Each badge is checked like a scanned QR. */
export async function readInbox(id: string, secret: string): Promise<InboxScan[] | null> {
  const { data, error } = await supabase.rpc("read_recruiter_inbox", { inbox_id: id, inbox_secret: secret });
  if (error || !Array.isArray(data)) return null;
  const out: InboxScan[] = [];
  for (const row of data as { payload?: unknown; scanned_at?: unknown }[]) {
    const shared = typeof row.payload === "string" ? decodeShared(row.payload) : null;
    const at = typeof row.scanned_at === "string" ? Date.parse(row.scanned_at) : NaN;
    if (shared && shared.id !== id) out.push({ shared, scannedAt: Number.isFinite(at) ? Math.min(at, Date.now()) : Date.now() });
  }
  return out;
}
