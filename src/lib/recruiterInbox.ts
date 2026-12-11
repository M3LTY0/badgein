// Recruiter inbox (supabase/recruiter-inbox.sql): an attendee who scans a recruiter's badge sends their own badge to
// that recruiter, and the recruiter's dashboard picks it up. Nobody signs in for this: the recruiter's phone holds a
// private secret (never in the QR) that is needed to read the inbox.
import { supabase } from "./supabase";
import { decodeShared, isEmployerBadge, type SharedProfile } from "./badgeLink";

/** Recruiter's phone: claim (or re-confirm) the inbox for its badge. False if offline or not set up. */
export async function registerInbox(inboxId: string, secret: string): Promise<boolean> {
  const { data, error } = await supabase.rpc("register_recruiter_inbox", { inbox_id: inboxId, inbox_secret: secret });
  return !error && data === true;
}

/** Attendee's phone: send their badge to the recruiter whose badge they scanned. False if it didn't go through. */
export async function sendToRecruiter(inboxId: string, attendeeId: string, encodedBadge: string): Promise<boolean> {
  const { data, error } = await supabase.rpc("send_to_recruiter", {
    inbox_id: inboxId,
    scanner_id: attendeeId,
    badge_payload: encodedBadge,
  });
  return !error && data === true;
}

export type InboxScan = { shared: SharedProfile; scannedAt: number };

/** Recruiter's phone: everyone who has scanned this badge, newest first. Each badge is checked like a scanned QR. */
export async function readInbox(inboxId: string, secret: string): Promise<InboxScan[] | null> {
  const { data, error } = await supabase.rpc("read_recruiter_inbox", { inbox_id: inboxId, inbox_secret: secret });
  if (error || !Array.isArray(data)) return null;
  const out: InboxScan[] = [];
  for (const row of data as { payload?: unknown; scanned_at?: unknown }[]) {
    const shared = typeof row.payload === "string" ? decodeShared(row.payload) : null;
    const at = typeof row.scanned_at === "string" ? Date.parse(row.scanned_at) : NaN;
    if (shared && !isEmployerBadge(shared)) out.push({ shared, scannedAt: Number.isFinite(at) ? Math.min(at, Date.now()) : Date.now() });
  }
  return out;
}
