import { test as base, expect, type BrowserContextOptions, type Page } from "@playwright/test";
import { Database } from "./database";
import { APP_URL, SUPABASE_URL } from "./env";
import { FakeSupabase } from "./supabase";

export { expect };

/** One person with their own phone or laptop: a separate browser, sharing only the (fake) Supabase with the others. */
export class Person {
  constructor(readonly page: Page, readonly supabase: FakeSupabase) {}

  async signUp(role: "attendee" | "employer", name: string, company = "") {
    await this.page.goto("/welcome");
    await this.fillSignUp(role, name, company);
  }

  async fillSignUp(role: "attendee" | "employer", name: string, company = "") {
    if (role === "employer") await this.page.getByRole("radio", { name: "I'm recruiting" }).click();
    await this.page.getByLabel("Your name").fill(name);
    if (role === "employer") await this.page.getByLabel("Company").fill(company);
    await this.page.getByRole("button", { name: "Create account" }).click();
    await expect(this.page).toHaveURL(role === "employer" ? "/employer" : "/profile");
  }

  /** Sign up as an attendee, fill in the profile and stop on the badge screen. */
  async makeAttendeeBadge(p: { name: string; program?: string; skills?: string[]; certs?: string[]; linkedin?: string }) {
    await this.signUp("attendee", p.name);
    await this.fillProfile(p);
    return this.badgeLink();
  }

  async fillProfile(p: { program?: string; skills?: string[]; certs?: string[]; linkedin?: string }) {
    if (p.program) await this.page.getByLabel("Program", { exact: true }).fill(p.program);
    for (const s of p.skills ?? []) await this.addOwn("skill", s);
    for (const c of p.certs ?? []) await this.addOwn("certification", c);
    if (p.linkedin) await this.page.getByLabel("LinkedIn profile").fill(p.linkedin);
    await this.page.getByRole("button", { name: "Get my badge" }).click();
    await expect(this.page).toHaveURL("/badge");
  }

  async addOwn(kind: "skill" | "certification", text: string) {
    await this.page.getByLabel(`Add your own ${kind}`).fill(text);
    await this.page.getByLabel(`Add your own ${kind}`).press("Enter");
  }

  /** Sign up as a recruiter and open My badge, which also opens their inbox. Returns the badge link. */
  async makeRecruiterBadge(name: string, company: string) {
    await this.signUp("employer", name, company);
    await this.page.getByRole("link", { name: "My badge" }).click();
    await this.page.getByRole("button", { name: "Copy badge link" }).click();
    await expect(this.page.getByRole("button", { name: "Copied" })).toBeVisible();
    return this.page.evaluate(() => navigator.clipboard.readText());
  }

  badgeLink() {
    return this.page.getByLabel("Badge link").inputValue();
  }

  /** Waits until this person's inbox exists, so a badge sent to them has somewhere to land. */
  async inboxReady() {
    await expect.poll(() => this.supabase.calls).toContain("register_recruiter_inbox");
  }

  /** Look at the inbox now instead of waiting for the 10-second check (what coming back to the tab does). */
  async checkInbox() {
    await this.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  }

  /** Hold a picture of a QR code up to this person's camera. Call before opening the scanner. */
  async pointCameraAt(png: Buffer) {
    await this.page.addInitScript((src) => {
      navigator.mediaDevices.getUserMedia = async () => {
        const image = new Image();
        image.src = src;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = 640;
        canvas.height = 480;
        const ctx = canvas.getContext("2d")!;
        const draw = () => {
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, 640, 480);
          ctx.drawImage(image, 120, 40, 400, 400);
        };
        draw();
        setInterval(draw, 50); // a canvas only sends a video frame when it's drawn on
        return canvas.captureStream(20);
      };
    }, `data:image/png;base64,${png.toString("base64")}`);
  }
}

type Fixtures = {
  /** The in-memory database, empty at the start of each test. */
  db: Database;
  /** Opens a new browser for one more person. */
  newPerson: (options?: BrowserContextOptions) => Promise<Person>;
};

export const test = base.extend<Fixtures, { workerDb: Database }>({
  workerDb: [
    async ({}, use) => {
      const db = await Database.create();
      await use(db);
      await db.pg.close();
    },
    { scope: "worker" },
  ],

  db: async ({ workerDb }, use) => {
    await workerDb.reset();
    await use(workerDb);
  },

  newPerson: async ({ browser, db, contextOptions, permissions, viewport }, use) => {
    const contexts: { close: () => Promise<void> }[] = [];
    const leaks: string[] = [];
    await use(async (options) => {
      const context = await browser.newContext({ ...contextOptions, baseURL: APP_URL, permissions, viewport, ...options });
      contexts.push(context);
      // Nothing may leave this machine. Later routes win, so the fakes below are the only way out of this one.
      await context.route("**/*", (route) => {
        const { origin, protocol } = new URL(route.request().url());
        if (origin === APP_URL || protocol === "data:" || protocol === "blob:") return route.continue();
        leaks.push(route.request().url());
        return route.abort();
      });
      await context.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.fulfill({ contentType: "text/css", body: "" }));
      // The dev proxy would pass this on to `npm run api`, and so to the paid AI, if someone has it running.
      await context.route("**/api/**", (route) => route.fulfill({ status: 503, json: { error: "resume parsing is not configured" } }));
      const supabase = new FakeSupabase(db);
      await supabase.install(context);
      return new Person(await context.newPage(), supabase);
    });
    await Promise.all(contexts.map((c) => c.close()));
    expect(leaks, `requests to the outside world (only ${APP_URL} and the fake ${SUPABASE_URL} are allowed)`).toEqual([]);
  },
});
