# badgeIn: handoff

Everything someone needs to pick up badgeIn and expand it: what it is, how it works, where everything lives, how to
run and operate it, what is fragile, and what to build next. Written 2026-12-30, after the Dec 11 finale.

For day-to-day setup steps see `README.md`. This document explains the *why* and the state of things, and links to the
code that matters.

---

## 1. What badgeIn is

A digital badge for career fairs. Attendees make a profile (name, program, skills, certifications, resume file name,
LinkedIn), get a badge with a QR code, and recruiters scan it to collect candidates. It is a web app; nobody installs
anything.

**Who uses it**

| Role | Gets | Main screens |
|---|---|---|
| Attendee | A badge (QR, optional NFC sticker), a list of people they met | `/profile`, `/badge`, `/scan`, `/connections` |
| Employer (recruiter) | A candidate dashboard, their own recruiter badge | `/employer`, `/employer/badge` |
| Visitor (no account) | Can open any badge link and save it (then makes an account) | `/p`, `/b/:code`, `/welcome` |
| Badge maker (the team) | Writes NFC stickers | `/maker` (unlinked, allow-listed in Supabase) |

**Status:** a working prototype that ran at the emergeX finale on 2026-12-11. It is live, but most data lives in each
person's browser. It is not production software yet (see section 9).

---

## 2. Where things are

| Thing | Where |
|---|---|
| Live site | https://badgein-sandy.vercel.app |
| Repo | `M3LTY0/badgein` on GitHub, default branch `main` |
| Hosting | Vercel project `badgein` (team slug `web-dev-a7be`), Hobby plan, auto-deploys `main` |
| Database / auth | Supabase project ref `yhelornwtkajztzsdelo` (free tier). Owned by a groupmate; the project lead has Admin. |
| AI | Anthropic API, key stored only in Vercel as `ANTHROPIC_API_KEY` (Sensitive) |
| LinkedIn sign-in | A LinkedIn developer app ("Sign In with LinkedIn using OpenID Connect"), configured in Supabase → Auth → Providers |
| emergeX booth | `src/lib/emergex.ts` (finale URL by default, override with `VITE_EMERGEX_BOOTH_URL`) |
| Brand assets | `brand/` (logo, lockups, banner), app icons in `public/` |
| Test resumes | `test-data/` (two fictional PDFs) |

---

## 3. Tech stack

- **Frontend:** Vite 8, React 19, TypeScript 7, Tailwind CSS v4, react-router 7. Single-page app; `vercel.json`
  rewrites every non-`/api` path to `index.html`.
- **QR:** `qrcode.react` to draw, `jsqr` as the camera-decoding fallback when the browser has no `BarcodeDetector`.
- **PDF:** `pdfjs-dist`, loaded lazily, reads resumes in the browser.
- **Backend:** one Vercel function, `api/parse-resume.ts` (Anthropic SDK). Locally `npm run api` runs the same code
  via `server/parse-resume.mjs`, and the Vite dev server proxies `/api` to it.
- **Supabase:** `@supabase/supabase-js` for LinkedIn OAuth and a handful of RPC functions. No tables are read directly.
- **Unused dependency:** `@supabase/ssr` is installed but imported nowhere. Safe to remove.
- **No tests, no linter config, no CI** beyond Vercel's build (`tsc -b && tsc -p api && vite build`). Every change so far
  was checked with ad-hoc Playwright scripts against a local build with Supabase mocked (see section 8).

---

## 4. Repo map

```
api/parse-resume.ts         Vercel function: resume text -> structured fields via Claude (Haiku)
server/parse-resume.mjs     Local runner for the same function
supabase/
  sticker-badges.sql        NFC short links + makers allow-list (already run on live Supabase)
  recruiter-inbox.sql       Two-way connection inboxes (already run on live Supabase)
src/
  App.tsx                   Routes and providers
  AccountContext.tsx        Local account (role, name, org), sign-out wipes the device
  ProfileContext.tsx        Attendee profile + sharing toggles (localStorage)
  ConnectionsContext.tsx    Saved connections for both roles (localStorage)
  components/
    Header.tsx              Logo (hold 1s = reset device), account chip, sign out
    InboxSync.tsx           Polls the person's inbox every 10s, sends pending badges
    Scanner.tsx             Camera-first QR scanner + paste-a-link fallback
    StickerWriter.tsx       Web NFC writing (Android Chrome)
    StickerLinkCopy.tsx     Copy the short link for the NFC Tools app (every other browser)
    PhoneFrame.tsx          Phone mockup on wide screens, full-screen on phones
    RouteGuards.tsx         RequireRole, Home (landing vs redirect)
    EmergexButton.tsx, Avatar.tsx, Logo.tsx, QrN.tsx
  lib/
    badgeLink.ts            Badge encoding/decoding, LinkedIn validation, QR size limit (core file)
    badgeInbox.ts           Inbox ids/secrets, send/read via Supabase RPC
    pendingConnections.ts   Badges a visitor saved before signing up
    employerBadge.ts        Recruiter badge (title, LinkedIn, hiring for, inbox secret)
    stickerBadges.ts        Short sticker links: create, look up, maker check
    nfc.ts                  Web NFC helpers and error messages
    resumeParser.ts         PDF text extraction, AI call, keyword-matching fallback
    exportCandidates.ts     Employer CSV export
    options.ts              Hardcoded skill and certification lists
    linkedin.ts, supabase.ts, emergex.ts
  screens/
    Inbox.tsx               Landing page for signed-out visitors ("/")
    Welcome.tsx             Create account (name only) or LinkedIn
    Profile.tsx             Attendee profile form + resume upload
    Badge.tsx               Attendee badge (QR, link, emergeX tile)
    Scan.tsx                Attendee scanner
    Connections.tsx         Attendee "My connections"
    PublicProfile.tsx       What any badge link opens (/p#d=...): auto-connect, two-way send, save
    StickerBadge.tsx        /b/:code: looks up a sticker, then shows PublicProfile
    Employer.tsx            Recruiter dashboard (filters, details, notes, status, CSV, share QR)
    EmployerBadge.tsx       Recruiter's own badge
    Maker.tsx               Badge station for writing stickers
```

---

## 5. How it works

### 5.1 Accounts and storage (all local)

There are no real user accounts. `/welcome` asks for a name (and company for employers) and saves an account object in
`localStorage`. Everything else is in `localStorage` too:

| Key | What |
|---|---|
| `badgein.account` | `{ role, name, org, createdAt }` |
| `badgein.profile` | Attendee profile incl. 8-hex `id`, `share` toggles, LinkedIn photo |
| `badgein.connections` | Saved connections (+ employer status/notes, `scannedYou`) |
| `badgein.employerBadge` | Recruiter badge incl. 8-hex `id` and inbox `secret` |
| `badgein.inbox` | Attendee inbox `{ id, secret }` |
| `badgein.pendingConnections` | Badges saved by a visitor before sign-up |
| `badgein.demoSeeded` | Legacy flag, only cleared |
| `sb-*` | Supabase auth session (LinkedIn) |

Sign out, or holding the logo for a second, deletes all of these and reloads. One account per browser. On iPhone,
Safari and a home-screen web app have separate storage, which matters for stickers (they always open in Safari).

"Continue with LinkedIn" uses Supabase OAuth only to read the person's name and photo, then creates the same local
attendee account. The Supabase session is only used for real authorization at `/maker`.

### 5.2 The badge link (the core idea)

A badge is a link: `https://<site>/p#d=<base64url JSON>` (`src/lib/badgeLink.ts`). The JSON is
`{ i: id, n: name, p: program, s: skills[], c: certs[], r: resume file name, l: linkedin }`, plus `k: "e", o: org` on
recruiter badges. The profile's sharing toggles decide what goes in. Because the data is in the hash, it never reaches
a server, and scanning works offline if the app is already open.

Every decoded badge is treated as untrusted: strings capped at 200 chars, lists at 30 items, LinkedIn links
normalized. A QR can hold about 2,300 characters (`MAX_QR_LENGTH`); bigger badges show a message instead of a QR.

Consequences: badges can't be revoked or updated after sharing, and anyone can craft a link with any name (no
authenticity).

### 5.3 Connecting

- **Ways in:** in-app scanner (camera auto-starts, paste link as fallback), the phone's own camera opening `/p`,
  tapping an NFC sticker (`/b/:code`), Android in-app NFC read on the employer dashboard.
- **Auto-connect:** anyone with an account who opens someone else's badge saves it immediately and sees a green
  "Connected with X" card. Opening your own badge says "This is your badge."
- **Visitors:** see the profile and a Save connection button. It saves the person, records them in
  `pendingConnections`, and sends them to `/welcome` with a "One step to save X" banner.

### 5.4 Two-way connections (Supabase inbox)

Every badge (attendee or recruiter) has an inbox in Supabase keyed by the badge id. The owner's phone holds a random
secret that is never in the QR. When A opens B's badge, A's app sends A's own badge to B's inbox. B's app
(`InboxSync`, every 10 s while visible) reads it with the secret and adds A, tagged "Scanned you".

- Opening a badge from My connections doesn't send (only real scans do).
- Recruiters create their badge (and inbox) on first scan if they haven't opened My badge.
- Visitors who sign up: their badge goes to everyone they saved, once they have one to send (attendees after leaving the
  profile form). Three tries each, then dropped.
- Employer↔employer scans land under "Recruiters you've met".
- The SQL keeps the old "recruiter" names (`register_recruiter_inbox`, `send_to_recruiter`, `read_recruiter_inbox`) even
  though every role uses them.

### 5.5 NFC stickers

NTAG213 stickers hold about 130 characters, too few for a badge link. So the badge is saved in Supabase
(`sticker_badges`) under a random 16-hex code and the sticker holds `https://<site>/b/<code>` (~50 chars).

- **Writing** is limited to people in the `badge_makers` table, enforced in the `create_sticker_badge` function (the
  `/maker` page being unlinked is not the protection). Makers sign in with LinkedIn at `/maker`.
- Android Chrome writes directly (Web NFC) and locks the sticker by default (permanent). Every other browser gets a copy
  box with the link minus `https://`, for pasting into the NFC Tools app (URL / URI record).
- A sticker always opens the badge as it was when written. Profile changes need a new sticker.
- Tapping needs a connection (lookup); the QR doesn't.
- Write real stickers from the live site, never a preview deployment (previews sit behind Vercel login).

### 5.6 Recruiter dashboard (`Employer.tsx`)

Candidate table with program filter chips (Software Dev, Data Analytics, UX Design, grouped by `programGroup`) and a
skill dropdown built from the candidates, a details panel (certs, skills, resume name, LinkedIn, private notes, status:
New / Interested / Follow up / Not interested), "Recruiters you've met", CSV export (with "How you met"), My badge, Scan
badge (camera, paste, Android NFC tap) and Share via QR code (re-encodes the candidate's shared fields only, never notes
or status). Stats "Paper resumes" is a hardcoded 0 and the event name is hardcoded.

### 5.7 Resume parsing

Profile → Upload resume (PDF). The PDF is read in the browser with pdf.js. If the API is up, only the **text** goes to
`/api/parse-resume`, which asks Claude Haiku (`claude-haiku-5-5`, override with `RESUME_MODEL`) for name, program,
LinkedIn, skills and certs with a JSON schema. Otherwise keyword matching against `options.ts` runs locally
(`resumeParser.ts`). Skills and certs are only ever added, never removed. The PDF file itself is never uploaded; only
its file name travels on the badge.

API guards (no login): same-origin check, 200 KB body, 30,000-char text, 6 req/min/IP in memory (per instance), 25 s
timeout. The real backstop is the spend limit on the Anthropic workspace. `GET /api/parse-resume` reports whether the
key is configured and which model, never the key.

### 5.8 LinkedIn links

Only `linkedin.com/in/<slug>` (any subdomain) survives, normalized to `https://www.linkedin.com/in/<slug>`. Placeholders
(`test`, `your-name`, `john-doe`, ...), feed/company pages and other sites are dropped everywhere, including old saved
data. The profile form blocks "Get my badge" with a red message on a bad link. Whether the profile exists can't be
checked.

### 5.9 Layout

Under 640 px: no mockup, `html.phone-ui` sets the root font size so the phone screens (sized in `rem`) fill the width.
Wider: a phone mockup. The header and employer dashboard are sized in `px` on purpose and zoom with `.employer-scale`.

---

## 6. Supabase

### Schema (all RLS-enabled with no policies; access only through `security definer` functions)

**`supabase/sticker-badges.sql`**

| Object | Purpose | Callable by |
|---|---|---|
| `badge_makers(user_id → auth.users, note, added_at)` | Who may write stickers | none (edit in dashboard/SQL) |
| `sticker_badges(code pk, payload, created_by, created_at)` | Badge behind each sticker | none directly |
| `is_badge_maker()` | Is the signed-in user a maker | authenticated |
| `create_sticker_badge(payload)` → code | Save a badge, makers only (`42501` otherwise) | authenticated |
| `get_sticker_badge(badge_code)` → payload | Look up one exact code | anon, authenticated |

**`supabase/recruiter-inbox.sql`**

| Object | Purpose | Callable by |
|---|---|---|
| `recruiter_inboxes(badge_id pk, secret_hash)` | One inbox per badge id, sha256 of its secret | none directly |
| `recruiter_scans(badge_id fk, attendee_id, payload ≤ 8000, scanned_at, unique(badge_id, attendee_id))` | Badges sent to an inbox | none directly |
| `register_recruiter_inbox(inbox_id, inbox_secret)` → bool | First caller claims the id; later calls check the secret | anon, authenticated |
| `send_to_recruiter(inbox_id, scanner_id, badge_payload)` → bool | Upsert a badge into an inbox (false if no inbox or ≥ 2000 scans) | anon, authenticated |
| `read_recruiter_inbox(inbox_id, inbox_secret)` | Newest 500, only with the right secret | anon, authenticated |

### Settings that must stay

- Auth → URL Configuration: Site URL `https://badgein-sandy.vercel.app`; Redirect URLs include
  `https://badgein-sandy.vercel.app/**`.
- Auth → Providers: LinkedIn (OIDC) on, with the LinkedIn app's client id/secret (secret lives only there).

### Operations

```sql
-- Add a badge maker (they must sign in at /maker once first)
insert into public.badge_makers (user_id, note)
select id, 'teammate' from auth.users where email = 'THEIR-LINKEDIN-EMAIL'
on conflict do nothing;

-- List makers
select u.email, m.note, m.added_at from public.badge_makers m join auth.users u on u.id = m.user_id;

-- Remove a maker
delete from public.badge_makers where user_id = (select id from auth.users where email = 'THEIR-LINKEDIN-EMAIL');

-- Wipe two-way connection data after an event (stickers unaffected)
truncate public.recruiter_scans, public.recruiter_inboxes;
```

- **Free projects pause after about a week idle.** Check before every event; Restore if paused. LinkedIn sign-in,
  stickers and two-way connections all stop while paused (QR badges keep working).
- The project is owned by a groupmate. If access is lost, a new project works: run both SQL files, set up the LinkedIn
  provider and redirect URLs, change `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` in Vercel, redeploy, re-add makers.
  Existing stickers would stop resolving.

---

## 7. Configuration and deployment

| Variable | Where | Secret? | Notes |
|---|---|---|---|
| `VITE_SUPABASE_URL` | Vercel | no | Baked into the bundle |
| `VITE_SUPABASE_ANON_KEY` | Vercel | no | Publishable key only. **Never** the service_role/secret key |
| `VITE_PUBLIC_URL` | Vercel / `.env` | no | Address QRs point at; falls back to the current origin |
| `VITE_EMERGEX_BOOTH_URL` | Vercel / `.env` | no | Must be `https://emergex.dev/projects/...`, else the tile hides |
| `VITE_RESUME_API` | optional | no | `off` forces keyword matching |
| `ANTHROPIC_API_KEY` | Vercel only, Sensitive | **yes** | Without it the API returns 503 and parsing falls back |
| `RESUME_MODEL` | optional | no | Default `claude-haiku-5-5` |

- Push/merge to `main` → Vercel production deploy in about a minute. PR branches get preview deployments (behind
  Vercel login).
- `VITE_` changes need a redeploy to take effect.
- The HTML is served `max-age=0, must-revalidate` and there is no service worker, so a refresh always gets the new
  version. Home-screen web apps must be closed and reopened.
- Vercel Hobby is for non-commercial use. A commercial badgeIn needs Pro.

Local:

```bash
npm install
cp .env.example .env    # fill in what you need
npm run dev             # http://localhost:5173
npm run api             # optional, Node 22.18+, resume AI locally
```

---

## 8. Testing (how it has been done)

There is no test suite. Changes were verified with throwaway Playwright scripts:

1. Build with fake Supabase: `VITE_SUPABASE_URL=https://fake.supabase.co VITE_SUPABASE_ANON_KEY=anon VITE_PUBLIC_URL=https://badgein-sandy.vercel.app npx vite build --outDir /tmp/dist`
2. Serve it: `npx vite preview --outDir /tmp/dist --port 4190 --strictPort`
3. In Playwright, route `https://fake.supabase.co/**` to an in-memory fake of the RPC functions, seed `localStorage`
   (`badgein.account`, `badgein.profile`, `badgein.connections`) and drive several browser contexts as different people.
4. Fake camera for scanner tests: Chromium flags `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream
   --use-file-for-fake-video-capture=<a .y4m of a QR>`.
5. Live smoke tests block `**/*.supabase.co/**` so no test data reaches the real database.

SQL was tested on a throwaway local Postgres 16. Turning these scripts into a committed Playwright suite plus a pgTAP or
SQL test file is the first recommended engineering task.

---

## 9. Known limits, risks and tech debt

**Product limits**
- Data lives per browser. Lose the phone or clear the browser and connections are gone. No sync across devices.
- Employers only see attendees they scanned or who scanned them.
- Resume is a file name only; employers can't open it.
- Badges can't be updated or revoked once shared; locked stickers are frozen.
- Event name ("Career Fair 2026"), program groups, skill/cert lists and emergeX URL are hardcoded.
- One event, one school. No organizer view, no analytics.

**Security and privacy**
- No authentication for the app itself; anyone holding the phone is that account.
- Badges are unauthenticated: anyone can make a link claiming any name.
- Anyone who knows a badge id (it's in the QR) can push junk into that inbox (size-capped, 2,000-row cap).
- Inbox and sticker data (names, skills, LinkedIn) sits in Supabase with no retention policy or deletion path for the
  person it describes. Run the truncate after events; stickers need a policy.
- Resume text goes to Anthropic; the upload box says so. No consent log.
- API rate limit is per instance; the Anthropic spend limit is the backstop.
- Before handling real users at scale: privacy policy, data retention, a way to delete your data, and a review against
  Canadian privacy law (PIPEDA / Alberta PIPA) since the team is in Calgary.

**Tech debt**
- `@supabase/ssr` unused. Old "recruiter" names in SQL. `Employer.tsx` is ~480 lines and worth splitting
  (table, details panel, dialogs). `TODO(logic)` / `TODO(backend)` comments mark the hardcoded spots (14 in `src/`).
- Mixed `px`/`rem` sizing by design (see 5.9); new phone screens should use `rem`.
- Polling every 10 s per open tab; fine at fair scale, wasteful at large scale (Supabase Realtime would replace it).

---

## 10. Expansion roadmap (recommended order)

1. **Foundations (do first)**
   - Commit a Playwright test suite from section 8, plus CI (GitHub Actions or Vercel CI) running build + tests on PRs.
   - Remove `@supabase/ssr`, rename inbox SQL to neutral names (with a migration), split `Employer.tsx`.
   - Move Supabase to a project the team owns (or get ownership transferred); keep SQL as numbered migrations.
2. **Real accounts and sync**
   - Use Supabase Auth for everyone (LinkedIn already works; add email magic links). Store profiles and connections in
     tables with RLS policies keyed on `auth.uid()`. This fixes lost phones, multi-device use and most TODOs.
   - Keep the offline QR: badges can still carry data, but sign them (or carry only an id) so they can't be forged.
3. **Resumes**
   - Upload PDFs to Supabase Storage (private bucket, signed URLs for employers who connected). Add consent text.
4. **Events (multi-tenant)**
   - `events` table (name, dates, school, emergeX link, program groups, skill lists). Attendees and employers join an
     event; replaces every hardcoded event string and list.
   - Organizer dashboard: attendance, scans per booth, top skills, exports.
5. **Recruiter tools**
   - Team accounts per company (shared candidate list instead of QR handoffs), richer statuses, follow-up emails,
     ATS/CSV integrations.
6. **Attendee tools**
   - Apple/Google Wallet passes (TODO in `Badge.tsx`), editable profile that updates stickers (short link resolves to the
     live profile once accounts exist), "who scanned me" timeline.
7. **Live updates**
   - Replace inbox polling with Supabase Realtime.
8. **Compliance**
   - Privacy policy, retention jobs (e.g. delete inbox rows 30 days after an event), data export/delete for users.

---

## 11. Event-day runbook

1. A few days before: open Supabase (un-pause), check `GET /api/parse-resume` says `configured: true`, set
   `VITE_EMERGEX_BOOTH_URL` for the event and redeploy, check the Anthropic spend limit.
2. Add any new badge makers (section 6). Makers sign in at `/maker` on their own phone first.
3. Write one unlocked test sticker, tap it with an iPhone and an Android phone, then write the rest locked.
4. Tell people to use badgeIn in the browser, not as a home-screen app, and to refresh once after any deploy.
5. Don't sign out at the booth: it wipes the device. Hold the logo to reset a shared demo phone between people.
6. After the event: export CSVs from recruiter phones if wanted, then run the truncate query if inbox data shouldn't be
   kept.

---

## 12. History

Started 2026-10-29. Key milestones (each a merged PR on `M3LTY0/badgein`):

- QR badge links, Vercel deploy, phone sizing (Nov)
- Supabase LinkedIn sign-in, camera fallback (jsQR), logo (#8–#10)
- AI resume parsing with Claude Haiku (#11), LinkedIn photo
- NFC stickers (#12), short links + makers allow-list (#13), NFC Tools fallback (#15–#17)
- Attendee My connections and auto-connect (#14)
- Recruiter badges (#18), recruiter inbox and sample data removal (#19), polish (#20)
- Two-way connections for everyone, LinkedIn link checks (#21)
- Camera-first scanner, obvious "Connected" card (#22)
- Visitor save-then-sign-up (#23)
- Share a candidate between recruiters by QR (#24)
