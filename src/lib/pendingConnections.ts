// Badges a visitor saved before they had an account. Saving adds them to the connections list straight away (it is
// kept through sign-up); this list only remembers who they were, so that once the visitor has an account their own
// badge goes to each of these people too, the same two-way as an in-app scan (lib/badgeInbox.ts). Cleared on sign out.
import { sendMyBadge, type MyInbox } from "./badgeInbox";

export const PENDING_KEY = "badgein.pendingConnections";

export type Pending = { id: string; name: string; tries?: number };

export function loadPending(): Pending[] {
  try {
    const v = JSON.parse(localStorage.getItem(PENDING_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((p) => p && typeof p.id === "string" && typeof p.name === "string") : [];
  } catch {
    return [];
  }
}

function savePending(list: Pending[]) {
  try {
    if (list.length) localStorage.setItem(PENDING_KEY, JSON.stringify(list.slice(-20)));
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    /* storage blocked: nothing to send later */
  }
}

/** Remember a badge saved before sign-up (the newest goes last). */
export function addPending(p: { id: string; name: string }) {
  savePending([...loadPending().filter((x) => x.id !== p.id), { id: p.id, name: p.name }]);
}

/** "Alex Morgan", or "Alex Morgan and 2 more": the newest first. Empty if there are none. */
export function pendingLabel(list: Pending[]): string {
  if (!list.length) return "";
  const newest = list[list.length - 1].name;
  return list.length > 1 ? `${newest} and ${list.length - 1} more` : newest;
}

/** Send my badge to everyone saved before I had an account. Each is tried up to 3 times, then dropped. */
let sending = false;
export async function sendPending(me: MyInbox): Promise<void> {
  if (sending) return;
  sending = true;
  try {
    for (const p of loadPending()) {
      const ok = await sendMyBadge(p.id, me);
      const rest = loadPending().filter((x) => x.id !== p.id);
      const tries = (p.tries ?? 0) + 1;
      savePending(ok || tries >= 3 ? rest : [...rest, { ...p, tries }]);
    }
  } finally {
    sending = false;
  }
}
