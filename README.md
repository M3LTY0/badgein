# badgeIn prototype

```
npm install
npm run dev          # http://localhost:5173
```

## Phone vs laptop view

- **Under 640px wide (real phones):** no phone mockup. The screen fills the display and everything scales with the
  screen width (`html.phone-ui` in `src/index.css` sets the root font size, and the phone screens are sized in `rem`).
- **640px and wider:** the phone mockup (bezel, fixed size) is shown, zoomed to suit the window.
- When adding to a phone screen, size things in `rem` or Tailwind's built-in sizes (not `px`) so they scale with the phone.
  The header and the employer dashboard are the exceptions, and they are sized in `px` on purpose.

## Accounts

- Anyone who opens the site signs up at `/welcome` as an **attendee** (makes a badge) or an **employer** (scans badges and
  sees them in the dashboard). Name only, plus a company for employers. There is no password.
- With just a name, the account is saved in this browser only (`src/AccountContext.tsx`), one per browser. **Continue with
  LinkedIn** also saves it to an account, see below. Each role only sees its own
  screens: attendees get Profile, Badge and Scan, employers get the dashboard. Badge links (`/p`) open for anyone.
- **Signing out deletes everything saved on that device.** A LinkedIn account keeps its copy; a name-only account is gone.
  It does not delete badge copies already in Supabase (inboxes, stickers) or on other people's phones.
- `/privacy` (`src/screens/Privacy.tsx`) tells people what is kept and where. It is a draft: fill in `CONTACT` and
  `DATABASE_COUNTRY`, and update it with any change to what is collected or stored.
- Scanning a badge or opening a badge link (QR or NFC sticker) **connects automatically** for anyone with an account.
  Employers see connections in the dashboard; attendees see theirs on **My connections** (from the Badge screen).
- Employers have their own **recruiter badge** (dashboard → **My badge**): name, company, job title, LinkedIn and
  "Hiring for". Attendees scan it (or tap it on a sticker written at `/maker`) to save the recruiter to My connections.
- Employers see an attendee only after **scanning their badge** or being scanned by them.
- This is not real security: anyone using the device can use its account.

### Saving to a LinkedIn account

Someone who continues with LinkedIn, or taps **Save** on the profile, connections or dashboard screen, has their profile,
badge id and connections (with status and notes) saved in Supabase. Signing in on another device brings it all back, with
the same badge, so printed QRs and stickers keep working.

- The browser's copy stays the working one, so the app still works offline and saves when there's signal again. Changes
  from two devices are combined field by field (`src/lib/accountSync.ts`, `src/AccountSync.tsx`).
- Screens read and change the stored copy through `src/lib/deviceStore.ts`, because phones open a new tab per scan. Don't
  keep your own copy of it in state.
- One account has one badge id and one role at a time.
- A LinkedIn sign-in at `/maker` doesn't link the device to an account.
- **One-time setup:** run `supabase/migrations/0003_accounts.sql` in the Supabase SQL Editor, before deploying this. Until
  then sign-up still works, but the app says it can't save to the account yet.
- Row level security limits everyone to their own rows. `supabase/tests/accounts_test.sql` checks that.

## Setting up a new fair

Everything that changes between fairs is one entry in `src/lib/events.ts`: the name, the employer's program filters, the
skill and certification lists, and the emergeX booth (leave it out to hide that button).

1. Copy an entry in `EVENTS`, give it a new `id` (such as `sait-spring-2027`) and edit the rest.
2. Run `npm test` (Node 22.18+) to check it.
3. In Vercel, set `VITE_EVENT` to the new `id` and redeploy. The build stops if the id doesn't exist.

The site runs one fair at a time. Badges and connections people already saved carry over to the next one.

## Resume auto-fill (keyword matching)

Uploading a PDF on the Profile screen fills in name, program, LinkedIn, skills and certifications.
The PDF is read in the browser and the file is never uploaded. With AI parsing on (below), its text is sent to Anthropic.

- **Skills and certifications come from the dropdown lists** in `src/lib/events.ts`. Add an entry there and the
  resume search picks it up automatically: the entry's own text is a keyword, and anything in parentheses or split by
  `/` is too (`Cloud (AWS/Azure)` searches for cloud, aws, azure; `Machine Learning (ML/AI)` searches for ml, ai).
- For better accuracy on a specific entry, add hand-written patterns for it in `src/lib/resumeParser.ts`
  (`SKILL_PATTERNS` / `CERT_PATTERNS`). Example: `Java` must not match inside `JavaScript`.
- Certifications on a line that says "studying", "preparing", "pursuing" etc. are ignored (not held yet).
- Keyword matching is best-effort. Users are told to check the result, and the program field is the weakest part.

## AI parsing

When the resume API is available, the upload sends the resume's text (not the PDF) to `/api/parse-resume`, which asks
Claude (Haiku) to pull out the same fields. It also finds skills and certifications that aren't in the dropdown lists.
If the API is missing, slow or failing, the app falls back to keyword matching above, so upload always works.

- **Production:** `api/parse-resume.ts` runs as a Vercel function. Add `ANTHROPIC_API_KEY` in Vercel (Project >
  Settings > Environment Variables) and redeploy. Set a monthly spend limit for the key's workspace in the Claude Console.
- **Locally:** `cp .env.example .env`, add `ANTHROPIC_API_KEY`, then run `npm run api` (Node 22.18+) next to `npm run dev`.
- **Limits:** there is no login, so the endpoint only accepts requests from the site's own pages, caps the text at
  30,000 characters and allows 6 requests per minute per IP. The rate limit is per server instance, so it's best
  effort: the Console spend limit is the real backstop.
- Resume text is sent to Anthropic. Tell users before they upload.

## Demo data

There are no sample candidates any more: the employer list starts empty, and any samples left on a device from
earlier versions are dropped. **Hold the logo for a second** to reset a device: it clears everything saved on it.

## Two-way connections

When someone with an account opens a badge (phone camera, sticker, link, or the in-app scanner), their own badge is
also sent to that badge's owner, who gets them too, marked "Scanned you". It works for attendees and recruiters alike,
either way round; recruiters see each other under "Recruiters you've met" on the dashboard. Every badge has an inbox in
Supabase, and the owner's phone holds a private secret (never in the QR) that is needed to read it. The app checks for
new arrivals every 10 seconds while it's open (`src/components/InboxSync.tsx`, `src/lib/badgeInbox.ts`). One-time
setup: run `supabase/recruiter-inbox.sql` in the Supabase SQL Editor. Both people need the current version of the app.

Someone without an account who opens a badge and taps **Save connection** is saved straight away and sent to make an
account; the banner there names who they're saving. Once they have an account (for attendees, once they leave the
profile form), their badge goes to everyone they saved that way, so it's two-way too (`src/lib/pendingConnections.ts`).

## LinkedIn links

Only links that look like a real LinkedIn profile (`linkedin.com/in/<name>`) are kept, tidied to
`https://www.linkedin.com/in/<name>`. Other sites, LinkedIn's home, feed or company pages, and placeholders such as
`linkedin.com/in/test` or `your-name` are dropped everywhere, including on badges and saved connections from before, so
View LinkedIn never leads to a redirect. The profile and recruiter badge forms say why a link was rejected. Whether a
profile really exists can't be checked: LinkedIn doesn't allow that without signing in.

## QR badges

The badge QR encodes a link containing the profile (see `src/lib/badgeLink.ts`). Camera scanning needs `https` or `localhost`.
The address in the QR is `VITE_PUBLIC_URL` if set, otherwise wherever the app is running (see `.env.example`).

## NFC stickers

A sticker holds a short link (`/b/<code>`, about 50 characters, so it fits even an NTAG213). The badge itself is saved in
Supabase and looked up when the sticker is tapped (`src/lib/stickerBadges.ts`, `supabase/sticker-badges.sql`).

- **Writing is for badgeIn's makers only.** Open `/maker` in Chrome on an Android phone (Web NFC only works there),
  sign in with LinkedIn, scan the attendee's badge QR, then hold a blank sticker to the phone. Stickers are locked after
  writing by default so nobody can overwrite them; locking can't be undone. The page isn't linked from the app, but
  that isn't what locks it: Supabase refuses to save badges for anyone not in the `badge_makers` table.
- **Reading, any phone:** tapping a sticker opens the link. On iPhone it always opens in Safari, so employers should use
  badgeIn in Safari (a home-screen web app keeps separate data). A signed-in employer is connected automatically.
  Opening a sticker needs signal or wifi; the badge QR still works offline.
- **Reading, Android in the app:** **Scan badge → Or tap their NFC sticker** adds them without opening a browser tab.
- A locked sticker always opens the badge as it was when it was written. After a profile change, write a new sticker.
- Write real stickers from the **live site**: links written on a preview deployment point at the preview, which is
  behind the Vercel login.

### One-time setup (Supabase dashboard)

1. **SQL Editor → New query**, paste `supabase/sticker-badges.sql`, **Run**. Safe to run again.
2. **Authentication → URL Configuration → Redirect URLs**: make sure `https://<your site>/maker` is allowed
   (or `https://<your site>/**`), so LinkedIn sign-in comes back to the badge station.
3. Sign in once at `https://<your site>/maker`. It will say the account isn't a badge maker yet.
4. Back in the SQL Editor, add yourself (the query is at the bottom of the SQL file, with your LinkedIn email):
   `insert into public.badge_makers (user_id, note) select id, 'me' from auth.users where email = '...' on conflict do nothing;`
5. Reload `/maker`. The scanner appears.

## Tests

```bash
npx playwright install chromium   # once
npm test                          # everything, about half a minute
npx playwright test attendee      # one file while you work (add --ui to watch it)
```

GitHub runs the build and these tests on every pull request (`.github/workflows/test.yml`). Nothing in them can reach the
live Supabase project, LinkedIn or the paid AI:

- `tests/e2e/`: the app in a real browser, one browser per person: sign-up, badges, camera scanning, two-way connections,
  the recruiter dashboard, resumes and stickers. A test fails if the app contacts any outside address.
- `tests/sql/`: who can read and write what. The files in `supabase/` run on an in-memory Postgres, and the browser tests
  use that same database, so a change to the SQL is tested from both sides.
- `tests/unit/`: the badge link format (including badges already printed) and the resume API's limits.

If the app starts using a part of Supabase the tests don't imitate yet, the request gets a 501 naming what to add in
`tests/support/supabase.ts`.

## Putting it online (Vercel)

Once the app is on a public https address, anyone can open a badge link from any phone on any network.
`vercel.json` is already set up so links like `/p` work when opened directly.

### Option A: GitHub + Vercel website (recommended, redeploys automatically when you push)

1. Make a free account at github.com, click **New repository**, name it `badgein`, leave it empty, click **Create**.
2. In a terminal, inside this project folder:
   ```
   git init
   git add .
   git commit -m "badgeIn"
   git branch -M main
   git remote add origin https://github.com/YOUR-USERNAME/badgein.git
   git push -u origin main
   ```
   (`.gitignore` keeps `node_modules`, `dist` and `.env` out of the upload.)
3. Go to vercel.com, **Sign Up > Continue with GitHub**.
4. Click **Add New > Project**, pick the `badgein` repo, click **Import**.
5. Vercel detects Vite by itself (build command `npm run build`, output `dist`). Click **Deploy** and wait about a minute.
6. You get an address like `https://badgein-abc123.vercel.app`. Open it on your phone.

### Option B: command line only (no GitHub)

```
npx vercel          # first run: log in, accept the defaults
npx vercel --prod   # publish to the real address
```

### After the first deploy

- **Optional:** in Vercel, **Settings > Environment Variables**, add `VITE_PUBLIC_URL` = your address (no trailing path),
  then **Deployments > Redeploy**. This makes badges created while developing on localhost point at the live site.
- **Test it properly:** on your phone with Wi-Fi switched off (mobile data), open the address, fill in a profile, open
  the badge, and scan it with a second phone's normal camera app. The profile page should open.
- Vercel's free Hobby plan is meant for personal, non-commercial projects. If badgeIn becomes a business, check their terms.

### Known limits until there is a backend

Name-only accounts live in one browser, resumes are shared by file name only,
and a shared link can't be revoked.
