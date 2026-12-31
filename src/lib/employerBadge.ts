// An employer's own badge: what attendees scan (or tap, on a sticker) to save the recruiter to My connections.
// Name and company come from the employer's account; the rest is filled in on the employer badge screen.
// Kept in this browser, and saved to the account of someone signed in with LinkedIn (lib/accountSync.ts).
import type { Account } from "../AccountContext";
import { badgeUrlFor, encodeShared, normalizeLinkedin, type SharedProfile } from "./badgeLink";
import { readItem, writeItem } from "./deviceStore";

export const EMPLOYER_BADGE_KEY = "badgein.employerBadge";

/** `secret` unlocks the recruiter inbox (who scanned this badge). It stays on this phone and is never in the QR. */
export type EmployerBadge = { id: string; title: string; linkedin: string; hiring: string[]; secret: string };

const MAX = 80;
export const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
export const newSecret = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "")
    : Array.from({ length: 4 }, () => Math.random().toString(36).slice(2)).join("");

export function loadEmployerBadge(): EmployerBadge {
  try {
    const o = JSON.parse(readItem(EMPLOYER_BADGE_KEY) ?? "null");
    if (o && typeof o === "object" && typeof o.id === "string" && o.id) {
      const b: EmployerBadge = {
        id: o.id,
        title: typeof o.title === "string" ? o.title.slice(0, MAX) : "",
        linkedin: typeof o.linkedin === "string" ? o.linkedin.slice(0, 200) : "",
        hiring: Array.isArray(o.hiring) ? o.hiring.filter((x: unknown): x is string => typeof x === "string").slice(0, 8) : [],
        // Badges made before the inbox existed get a secret now; their id (and QR) stays the same.
        secret: typeof o.secret === "string" && o.secret.length >= 20 ? o.secret : newSecret(),
      };
      if (b.secret !== o.secret) saveEmployerBadge(b); // keep the new secret, or the inbox would lock itself out
      return b;
    }
  } catch {
    /* fall through to a new badge */
  }
  return { id: newId(), title: "", linkedin: "", hiring: [], secret: newSecret() };
}

/** True once this employer has opened My badge on this device (so attendees could have their QR). */
export function hasEmployerBadge(): boolean {
  return readItem(EMPLOYER_BADGE_KEY) !== null;
}

export function saveEmployerBadge(b: EmployerBadge) {
  writeItem(EMPLOYER_BADGE_KEY, JSON.stringify(b));
}

export function employerShared(account: Account, b: EmployerBadge): SharedProfile {
  return {
    id: b.id,
    name: account.name,
    program: b.title.trim(),
    skills: b.hiring,
    certs: [],
    resume: "",
    linkedin: normalizeLinkedin(b.linkedin),
    kind: "employer",
    org: account.org,
  };
}

export const employerBadgeUrl = (account: Account, b: EmployerBadge) => badgeUrlFor(encodeShared(employerShared(account, b)));
