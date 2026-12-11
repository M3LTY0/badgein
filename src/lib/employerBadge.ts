// An employer's own badge: what attendees scan (or tap, on a sticker) to save the recruiter to My connections.
// Name and company come from the employer's account; the rest is filled in on the employer badge screen.
// Saved in this browser only, like everything else.
import type { Account } from "../AccountContext";
import { badgeUrlFor, encodeShared, normalizeLinkedin, type SharedProfile } from "./badgeLink";

export const EMPLOYER_BADGE_KEY = "badgein.employerBadge";

export type EmployerBadge = { id: string; title: string; linkedin: string; hiring: string[] };

const MAX = 80;
const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);

export function loadEmployerBadge(): EmployerBadge {
  try {
    const o = JSON.parse(localStorage.getItem(EMPLOYER_BADGE_KEY) ?? "null");
    if (o && typeof o === "object" && typeof o.id === "string" && o.id) {
      return {
        id: o.id,
        title: typeof o.title === "string" ? o.title.slice(0, MAX) : "",
        linkedin: typeof o.linkedin === "string" ? o.linkedin.slice(0, 200) : "",
        hiring: Array.isArray(o.hiring) ? o.hiring.filter((x: unknown): x is string => typeof x === "string").slice(0, 8) : [],
      };
    }
  } catch {
    /* fall through to a new badge */
  }
  return { id: newId(), title: "", linkedin: "", hiring: [] };
}

export function saveEmployerBadge(b: EmployerBadge) {
  try {
    localStorage.setItem(EMPLOYER_BADGE_KEY, JSON.stringify(b));
  } catch {
    /* storage blocked: the badge lasts until the page closes */
  }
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
