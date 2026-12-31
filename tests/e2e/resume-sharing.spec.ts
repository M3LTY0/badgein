import type { Database } from "../support/database";
import { expect, test, type Person } from "../support/fixtures";

const PDF = "test-data/sample-resume-jordan-lee.pdf";
type User = { id: string; name: string };

const files = async (db: Database) => (await db.pg.query<{ name: string }>("select name from storage.objects order by name")).rows.map((r) => r.name);
const count = async (db: Database, table: string) => (await db.pg.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0].n;
const isSaved = (who: Person) => expect(who.page.getByText("Saved to your LinkedIn account")).toBeVisible({ timeout: 10_000 });

async function signUpWithLinkedIn(db: Database, who: Person, role: "attendee" | "employer", name: string, company = ""): Promise<User> {
  const user = { id: await db.addUser(), name };
  who.supabase.linkedInUser = user;
  await who.page.goto("/");
  await who.page.getByRole("button", { name: "Continue with LinkedIn" }).click();
  await who.fillSignUp(role, name, company);
  return user;
}

/** Jordan has saved a PDF, and Jordan and Rosa (a recruiter) are connected. */
async function connected(db: Database, newPerson: () => Promise<Person>) {
  const rosa = await newPerson();
  await signUpWithLinkedIn(db, rosa, "employer", "Rosa Diaz", "Northwind");
  await rosa.page.getByRole("link", { name: "My badge" }).click();
  await rosa.page.getByRole("button", { name: "Copy badge link" }).click();
  await expect(rosa.page.getByRole("button", { name: "Copied" })).toBeVisible();
  const link = await rosa.page.evaluate(() => navigator.clipboard.readText());
  await rosa.inboxReady();

  const jordan = await newPerson();
  const user = await signUpWithLinkedIn(db, jordan, "attendee", "Jordan Lee");
  await jordan.page.getByLabel("Upload resume (PDF)").setInputFiles(PDF);
  await expect(jordan.page.getByRole("button", { name: "Save my PDF" })).toBeVisible();
  expect(await files(db)).toEqual([]); // choosing a file doesn't upload it
  await jordan.page.getByRole("button", { name: "Save my PDF" }).click();
  await expect(jordan.page.getByText("Your PDF is saved privately")).toBeVisible();
  expect(await files(db)).toEqual([`${user.id}/resume.pdf`]);

  await jordan.page.goto(link);
  await expect(jordan.page.getByText("They get your badge too")).toBeVisible();
  await rosa.page.goto("/employer");
  await expect(rosa.page.getByRole("row").filter({ hasText: "Jordan Lee" })).toBeVisible();
  // Both sides have reached the server.
  await expect.poll(() => count(db, "public.connections")).toBe(2);
  await rosa.page.reload();
  return { rosa, jordan, user };
}
const openButton = (rosa: Person) => rosa.page.getByRole("button", { name: "Open resume (PDF)" });
const deleteData = async (who: Person) => {
  await who.page.goto("/privacy");
  await who.page.getByRole("button", { name: "Delete my data" }).click();
  await who.page.getByRole("button", { name: "Delete", exact: true }).click();
};

test("a recruiter opens a resume only while the student shares it with them", async ({ db, newPerson }) => {
  const { rosa, jordan } = await connected(db, newPerson);
  await expect(rosa.page.getByText("ask them to share it with you")).toBeVisible();
  await expect(openButton(rosa)).toHaveCount(0);

  await jordan.page.goto("/connections");
  await jordan.page.getByRole("button", { name: "Share my resume with Rosa Diaz" }).click();
  await expect(jordan.page.getByText("Rosa Diaz can open your resume")).toBeVisible();
  await rosa.checkInbox();
  const [tab] = await Promise.all([rosa.page.waitForEvent("popup"), openButton(rosa).click()]);
  await expect(tab.getByText("the resume")).toBeVisible();

  await jordan.page.getByRole("button", { name: "Stop sharing resume" }).click();
  await expect(jordan.page.getByRole("button", { name: "Share my resume with Rosa Diaz" })).toBeVisible();
  await openButton(rosa).click(); // still on screen from before
  await expect(rosa.page.getByText("They may have stopped sharing it")).toBeVisible();
});

test("a student can let any recruiter they connect with open it, and removing one closes it to them", async ({ db, newPerson }) => {
  const { rosa, jordan } = await connected(db, newPerson);
  await jordan.page.goto("/profile");
  await expect(jordan.page.getByRole("radio", { name: /Only recruiters I pick/ })).toBeChecked();
  await jordan.page.getByRole("radio", { name: /Any recruiter I connect with/ }).click();
  await expect(jordan.page.getByRole("radio", { name: /Any recruiter I connect with/ })).toBeChecked();
  await rosa.checkInbox();
  await expect(openButton(rosa)).toBeVisible();

  await jordan.page.goto("/connections");
  await expect(jordan.page.getByText("Rosa Diaz can open your resume")).toBeVisible();
  await jordan.page.getByRole("button", { name: "Remove" }).click();
  await jordan.page.getByRole("button", { name: "Remove" }).click(); // confirm
  await expect(jordan.page.getByText("No connections yet")).toBeVisible();
  await rosa.page.reload();
  await expect(rosa.page.getByText("ask them to share it with you")).toBeVisible();
  await expect(openButton(rosa)).toHaveCount(0);
});

test("a name-only student can sign in from the profile, then save the PDF", async ({ db, newPerson }) => {
  const jordan = await newPerson();
  await jordan.signUp("attendee", "Jordan Lee");
  await jordan.page.getByLabel("Upload resume (PDF)").setInputFiles(PDF);
  jordan.supabase.linkedInUser = { id: await db.addUser(), name: "Jordan Lee" };
  await jordan.page.getByRole("button", { name: "sign in with LinkedIn" }).click();
  await expect(jordan.page.getByText("Choose your resume again above")).toBeVisible();
  await expect(jordan.page).toHaveURL(/\/profile/);
  await jordan.page.getByLabel("Upload resume (PDF)").setInputFiles(PDF);
  await jordan.page.getByRole("button", { name: "Save my PDF" }).click();
  await expect(jordan.page.getByText("Your PDF is saved privately")).toBeVisible();
});

test("Delete my data removes an account's server copies and clears the browser", async ({ db, newPerson }) => {
  const { rosa, jordan, user } = await connected(db, newPerson);
  jordan.supabase.down = true;
  await deleteData(jordan);
  await expect(jordan.page.getByText("nothing was cleared from this browser")).toBeVisible();
  jordan.supabase.down = false;
  await jordan.page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(jordan.page.getByRole("link", { name: "Sign up manually" })).toBeVisible();
  expect(await jordan.page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/Jordan|Rosa|sb-/);
  expect(await files(db)).toEqual([]);
  expect(await count(db, "public.recruiter_scans")).toBe(0);
  expect((await db.pg.query("select 1 from auth.users where id = $1", [user.id])).rows).toEqual([]);
  // The recruiter's own list is theirs to keep, as the page says.
  await expect(rosa.page.getByRole("row").filter({ hasText: "Jordan Lee" })).toBeVisible();

  // The same person can come back and start fresh.
  await jordan.makeAttendeeBadge({ name: "Jordan Again" });
  await expect(jordan.page).toHaveURL("/badge");
});

test("Delete my data works for someone with just a name", async ({ db, newPerson }) => {
  const rosa = await newPerson();
  const link = await rosa.makeRecruiterBadge("Rosa Diaz", "Northwind");
  await rosa.inboxReady();
  const maya = await newPerson();
  await maya.makeAttendeeBadge({ name: "Maya Okafor" });
  await maya.page.goto(link);
  await expect(maya.page.getByText("They get your badge too")).toBeVisible();
  expect(await count(db, "public.recruiter_scans")).toBe(1);
  await deleteData(maya);
  await expect(maya.page.getByRole("link", { name: "Sign up manually" })).toBeVisible();
  expect(await count(db, "public.recruiter_scans")).toBe(0);
});

test("a second device holding a deleted badge starts over with a new one", async ({ db, newPerson }) => {
  const { jordan, user } = await connected(db, newPerson);
  const tablet = await newPerson();
  tablet.supabase.linkedInUser = user;
  await tablet.page.goto("/");
  await tablet.page.getByRole("button", { name: "Continue with LinkedIn" }).click();
  await expect(tablet.page).toHaveURL("/badge");
  await tablet.page.goto("/connections");
  await isSaved(tablet);
  const id = () => tablet.page.evaluate(() => JSON.parse(localStorage.getItem("badgein.profile")!).id as string);
  const old = await id();
  await deleteData(jordan);
  await expect(jordan.page.getByRole("link", { name: "Sign up manually" })).toBeVisible();

  // The tablet signs in again as a new LinkedIn user and saves what it still has.
  tablet.supabase.linkedInUser = { id: await db.addUser(), name: "Jordan Lee" };
  await tablet.page.goto("/connections");
  await expect(tablet.page.getByText("Only on this device")).toBeVisible({ timeout: 10_000 });
  await tablet.page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(async () => (await db.pg.query("select 1 from public.badges b join public.accounts p using (user_id) where p.role = 'attendee'")).rows.length, { timeout: 15_000 }).toBe(1);
  expect(await id()).not.toBe(old);
});
