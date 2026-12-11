import type { ProfileData } from "../ProfileContext";

/** What an employer sees after scanning a badge. Only fields the attendee chose to share are filled. */
export type SharedProfile = {
  id: string;
  name: string;
  /** Attendees: program of study. Employers: their job title. */
  program: string;
  /** Attendees: skills. Employers: what they're hiring for. */
  skills: string[];
  certs: string[];
  resume: string;
  linkedin: string;
  /** "employer" for a recruiter's badge. Missing on attendee badges (including every badge made before this). */
  kind?: "employer";
  /** Employers: company. */
  org?: string;
};

export const isEmployerBadge = (p: Pick<SharedProfile, "kind">) => p.kind === "employer";

// TODO(backend): today the badge link carries the profile itself (base64 in the URL hash), so scanning works
// with no server. Once there is an API, encode only `${origin}/p/<id>` and fetch the profile by id instead.
// That also makes the QR much smaller and lets the attendee change what is shared after printing a badge.

const MAX_TEXT = 200;
const MAX_ITEMS = 30;

const toB64 = (s: string) => {
  let bin = "";
  new TextEncoder().encode(s).forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const fromB64 = (s: string) => {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
};

/** Accept "linkedin.com/in/x" or a full URL. Anything that isn't http(s) is dropped (blocks javascript: links). */
/** Profile names people type when they don't have (or don't want to give) a real one. */
const PLACEHOLDER_SLUGS = new Set(
  ("test tests testing tester testuser test-user test123 abc abcd abcde abc123 asdf asdfg asdfgh asdfasdf qwerty xyz " +
    "yourname your-name yourusername your-username yourprofile your-profile your-linkedin name my-name myname " +
    "firstname lastname first-name last-name firstname-lastname first-last firstlast example examples sample demo " +
    "dummy fake placeholder none null undefined nil n-a user username profile linkedin john-doe jane-doe johndoe " +
    "janedoe hello foo bar foobar temp tbd todo lorem lorem-ipsum random something idk").split(" "),
);

/**
 * A LinkedIn profile link, tidied up (https://www.linkedin.com/in/<name>), or "" if it isn't one: another site,
 * LinkedIn's home, feed or search pages, and placeholders like linkedin.com/in/test are all dropped, so View LinkedIn
 * never leads to a redirect or the wrong page. It can't tell whether a profile really exists.
 */
export function normalizeLinkedin(raw: string): string {
  const v = raw.trim();
  if (!v) return "";
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    return "";
  }
  const host = u.hostname.toLowerCase();
  if ((u.protocol !== "https:" && u.protocol !== "http:") || (host !== "linkedin.com" && !host.endsWith(".linkedin.com"))) return "";
  // linkedin.com/in/<name>, possibly with a trailing slash, a sub-page or tracking parameters (all dropped).
  const m = u.pathname.match(/^\/in\/([^/]+)/i);
  let slug = "";
  try {
    slug = m ? decodeURIComponent(m[1]) : "";
  } catch {
    return "";
  }
  const plain = slug.toLowerCase().replace(/_/g, "-");
  const looksReal =
    plain.length >= 3 &&
    plain.length <= 100 &&
    /^[\p{L}\p{N}-]+$/u.test(plain) && // letters, numbers and hyphens, like LinkedIn's own
    /\p{L}/u.test(plain) && // not just numbers or hyphens
    !/^(.)\1*$/u.test(plain.replace(/-/g, "")) && // not "aaaa" or "x-x-x"
    !PLACEHOLDER_SLUGS.has(plain);
  return looksReal ? `https://www.linkedin.com/in/${encodeURIComponent(slug)}` : "";
}

/** Apply the attendee's sharing toggles to their profile. */
export function buildShared(p: ProfileData): SharedProfile {
  return {
    id: p.id,
    name: p.name,
    program: p.program,
    skills: p.skills,
    certs: p.share.certs ? p.certs : [],
    resume: p.share.resume ? p.resume : "",
    linkedin: p.share.linkedin ? normalizeLinkedin(p.linkedin) : "",
  };
}

/** The hash payload (compact keys keep the QR code less dense). */
export function encodeShared(s: SharedProfile): string {
  const employer = s.kind === "employer" ? { k: "e", o: s.org ?? "" } : {}; // attendee links stay as they were
  return toB64(JSON.stringify({ i: s.id, n: s.name, p: s.program, s: s.skills, c: s.certs, r: s.resume, l: s.linkedin, ...employer }));
}

/**
 * Address that goes into the QR code. Set VITE_PUBLIC_URL (for example https://badgein.vercel.app) so a badge made
 * on localhost still opens the live site on someone else's phone. If it is unset or invalid, the QR uses wherever
 * the app is currently running, which is already right when you open the live site itself.
 */
export function publicBase(): string {
  const configured = import.meta.env.VITE_PUBLIC_URL;
  if (configured) {
    try {
      const u = new URL(configured);
      if (u.protocol === "https:" || u.protocol === "http:") return u.origin;
    } catch {
      /* fall through to the warning below */
    }
    console.warn(`VITE_PUBLIC_URL "${configured}" is not a valid web address, using ${window.location.origin} instead.`);
  }
  return window.location.origin;
}

/** Full link that goes into the QR code. */
export function badgeUrl(p: ProfileData): string {
  return badgeUrlFor(encodeShared(buildShared(p)));
}

/** A QR code can hold about 2,300 characters at error-correction level M; past that it can't be drawn at all. */
export const MAX_QR_LENGTH = 2300;

/** Full badge link for an already-encoded payload (for example one just scanned from someone else's QR). */
export function badgeUrlFor(encoded: string): string {
  return `${publicBase()}/p#d=${encoded}`;
}

const str = (v: unknown) => (typeof v === "string" ? v.slice(0, MAX_TEXT) : "");
const strList = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, MAX_ITEMS).map((x) => x.slice(0, MAX_TEXT)) : [];

/** Decode the `d=` payload. Treats the data as untrusted: returns null if it isn't a valid badge. */
export function decodeShared(encoded: string): SharedProfile | null {
  try {
    const o = JSON.parse(fromB64(encoded));
    if (!o || typeof o !== "object") return null;
    const shared: SharedProfile = {
      id: str(o.i),
      name: str(o.n),
      program: str(o.p),
      skills: strList(o.s),
      certs: strList(o.c),
      resume: str(o.r),
      linkedin: normalizeLinkedin(str(o.l)),
      ...(o.k === "e" ? { kind: "employer" as const, org: str(o.o) } : {}),
    };
    return shared.id && shared.name ? shared : null;
  } catch {
    return null;
  }
}

/** Accepts a scanned/pasted badge link (or just its hash) and returns the profile plus the raw payload. */
export function parseBadgeLink(raw: string): { shared: SharedProfile; encoded: string } | null {
  const m = raw.match(/[#&?]d=([A-Za-z0-9_-]+)/);
  if (!m) return null;
  const shared = decodeShared(m[1]);
  return shared ? { shared, encoded: m[1] } : null;
}

/** Map a free-text program ("Software Development, SAIT") onto the employer filter groups. */
export function programGroup(program: string): string {
  const p = program.toLowerCase();
  if (p.includes("software") || p.includes("computer") || p.includes("web")) return "Software Dev";
  if (p.includes("data") || p.includes("analytic")) return "Data Analytics";
  if (p.includes("ux") || p.includes("design")) return "UX Design";
  return program.split(",")[0].trim() || "Other";
}
