import { expect, test } from "@playwright/test";
import { createServer, type ViteDevServer } from "vite";
import type { SharedProfile } from "../../src/lib/badgeLink";

// Loaded through Vite, because app code reads its settings from import.meta.env, which plain Node doesn't have.
let vite: ViteDevServer;
let lib: typeof import("../../src/lib/badgeLink");
test.beforeAll(async () => {
  vite = await createServer({ server: { middlewareMode: true, ws: false }, optimizeDeps: { noDiscovery: true }, appType: "custom", logLevel: "error" });
  lib = (await vite.ssrLoadModule("/src/lib/badgeLink.ts")) as typeof lib;
});
test.afterAll(() => vite.close());

const maya: SharedProfile = {
  id: "abcd1234",
  name: "Maya Okafor",
  program: "Software Development, SAIT",
  skills: ["React", "C#"],
  certs: ["Cisco CCNA"],
  resume: "maya.pdf",
  linkedin: "https://www.linkedin.com/in/maya-okafor",
};
const encodeRaw = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");

test("a badge survives the trip through a link", () => {
  expect(lib.decodeShared(lib.encodeShared(maya))).toEqual(maya);
  const accents = { ...maya, name: "Zoë Łukasz 李" };
  expect(lib.decodeShared(lib.encodeShared(accents))).toEqual(accents);
  const recruiter: SharedProfile = { ...maya, kind: "employer", org: "Northwind" };
  expect(lib.decodeShared(lib.encodeShared(recruiter))).toEqual(recruiter);
});

test("badges that are already printed or on stickers still open", () => {
  // A link in today's format, written out by hand. If this fails, every existing QR and sticker has stopped working.
  const link =
    "https://badgein-sandy.vercel.app/p#d=" +
    encodeRaw({ i: "abcd1234", n: "Maya Okafor", p: "Software Development, SAIT", s: ["React", "C#"], c: ["Cisco CCNA"], r: "maya.pdf", l: "https://www.linkedin.com/in/maya-okafor" });
  expect(lib.parseBadgeLink(link)?.shared).toEqual(maya);
});

test("things that aren't badges are refused", () => {
  for (const bad of ["", "https://example.com", "https://x.test/p#d=", "https://x.test/p#d=notbase64json"]) expect(lib.parseBadgeLink(bad)).toBeNull();
  expect(lib.decodeShared(encodeRaw({ n: "No id" }))).toBeNull();
  expect(lib.decodeShared(encodeRaw({ i: "abcd1234" }))).toBeNull();
  expect(lib.decodeShared(encodeRaw(null))).toBeNull();
});

test("an oversized or malformed badge is cut down to size", () => {
  const p = lib.decodeShared(encodeRaw({ i: "abcd1234", n: "x".repeat(5000), p: 42, s: [...Array(100).fill("React"), 7], c: "nope", l: "javascript:alert(1)" }));
  expect(p).toMatchObject({ program: "", certs: [], linkedin: "" });
  expect(p?.name).toHaveLength(200);
  expect(p?.skills).toHaveLength(30);
});

test("sharing switches decide what goes on the badge", () => {
  const profile = { ...maya, photo: "https://example.com/me.jpg", share: { resume: true, certs: true, linkedin: true } };
  expect(lib.buildShared(profile)).toEqual(maya);
  expect(lib.buildShared({ ...profile, share: { resume: false, certs: false, linkedin: false } })).toEqual({ ...maya, resume: "", certs: [], linkedin: "" });
});

test("only real-looking LinkedIn profile links are kept", () => {
  for (const good of ["linkedin.com/in/maya-okafor", "http://ca.linkedin.com/in/maya-okafor/?utm=x", " https://www.linkedin.com/in/maya-okafor/details "])
    expect(lib.normalizeLinkedin(good)).toBe("https://www.linkedin.com/in/maya-okafor");
  for (const bad of [
    "", "maya-okafor", "linkedin.com", "linkedin.com/feed", "linkedin.com/company/acme", "linkedin.com/in/your-name", "linkedin.com/in/test",
    "linkedin.com/in/12345", "linkedin.com/in/aaaa", "https://evil-linkedin.com/in/maya-okafor", "https://linkedin.com.evil.test/in/maya-okafor", "javascript:alert(1)",
  ])
    expect(lib.normalizeLinkedin(bad), bad).toBe("");
});

test("programs fall into the recruiter's filter groups", () => {
  expect(lib.programGroup("Software Development, SAIT")).toBe("Software Dev");
  expect(lib.programGroup("Data Analytics")).toBe("Data Analytics");
  expect(lib.programGroup("Digital Design")).toBe("UX Design");
  expect(lib.programGroup("Nursing, Mount Royal")).toBe("Nursing");
  expect(lib.programGroup("")).toBe("Other");
});
