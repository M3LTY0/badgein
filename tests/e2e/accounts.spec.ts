import type { Database } from "../support/database";
import { expect, test, type Person } from "../support/fixtures";

type User = { id: string; name: string };

/** What the account holds, straight from the database. */
const saved = async (db: Database, sql: string, id: string) => (await db.pg.query<Record<string, unknown>>(sql, [id])).rows;
const leads = (db: Database, id: string) => saved(db, "select name, status, notes from public.connections where user_id = $1 order by name", id);

const continueWithLinkedIn = async (who: Person, user: User) => {
  who.supabase.linkedInUser = user;
  await who.page.goto("/");
  await who.page.getByRole("button", { name: "Continue with LinkedIn" }).click();
};
const isSaved = (who: Person) => expect(who.page.getByText("Saved to your LinkedIn account")).toBeVisible({ timeout: 10_000 });
const notes = (who: Person) => who.page.getByLabel(/Private notes/);
const badgeId = (who: Person, key: string) => who.page.evaluate((k) => JSON.parse(localStorage.getItem(k)!).id as string, key);

/** A recruiter who signed up with just a name, met Maya, then saved everything to LinkedIn. */
const savedRecruiter = async (db: Database, newPerson: () => Promise<Person>) => {
  const maya = await newPerson();
  const mayaLink = await maya.makeAttendeeBadge({ name: "Maya Okafor", program: "Data Analytics" });
  const rosa = await newPerson();
  const user = { id: await db.addUser(), name: "Rosa Diaz" };
  await rosa.signUp("employer", "Rosa Diaz", "Northwind");
  await rosa.page.goto(mayaLink);
  await expect(rosa.page.getByText("Connected with Maya Okafor")).toBeVisible();
  await rosa.page.goto("/employer");
  await notes(rosa).fill("Great chat");
  await expect(rosa.page.getByText("Only on this device")).toBeVisible();
  expect(await leads(db, user.id)).toEqual([]);
  rosa.supabase.linkedInUser = user;
  await rosa.page.getByRole("button", { name: "Save", exact: true }).click();
  await isSaved(rosa);
  return { rosa, user };
};

test("a recruiter's leads come back on a new device, with the same badge", async ({ db, newPerson }) => {
  const { rosa, user } = await savedRecruiter(db, newPerson);
  expect(await leads(db, user.id)).toEqual([{ name: "Maya Okafor", status: null, notes: "Great chat" }]);

  const laptop = await newPerson();
  await continueWithLinkedIn(laptop, user);
  await expect(laptop.page).toHaveURL("/employer");
  await expect(laptop.page.getByRole("row").filter({ hasText: "Maya Okafor" })).toBeVisible();
  await expect(notes(laptop)).toHaveValue("Great chat");
  await expect(laptop.page.getByText("Northwind", { exact: false }).first()).toBeVisible();
  expect(await badgeId(laptop, "badgein.employerBadge")).toBe(await badgeId(rosa, "badgein.employerBadge"));
});

test("signing out clears the device but not the account", async ({ db, newPerson }) => {
  const { rosa, user } = await savedRecruiter(db, newPerson);
  const said: string[] = [];
  rosa.page.on("dialog", (d) => (said.push(d.message()), d.accept()));
  await rosa.page.getByRole("button", { name: "Sign out" }).click();
  await expect(rosa.page.getByRole("link", { name: "Sign up manually" })).toBeVisible();
  expect(said[0]).toContain("comes back when you sign in again");
  expect(await rosa.page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/Rosa|Maya|sb-/);
  expect(await leads(db, user.id)).toHaveLength(1);
  await continueWithLinkedIn(rosa, user);
  await expect(notes(rosa)).toHaveValue("Great chat");
});

test("changes made offline and on another device are both kept", async ({ db, newPerson }) => {
  const { rosa, user } = await savedRecruiter(db, newPerson);
  const laptop = await newPerson();
  await continueWithLinkedIn(laptop, user);
  await expect(notes(laptop)).toHaveValue("Great chat");

  rosa.supabase.down = true;
  await notes(rosa).fill("Call on Monday");
  await expect(rosa.page.getByText("as soon as we can reach it")).toBeVisible({ timeout: 15_000 });
  await laptop.page.getByRole("button", { name: "Mark interested" }).click();
  await expect.poll(() => leads(db, user.id)).toEqual([{ name: "Maya Okafor", status: "Interested", notes: "Great chat" }]);

  rosa.supabase.down = false;
  await rosa.page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => leads(db, user.id)).toEqual([{ name: "Maya Okafor", status: "Interested", notes: "Call on Monday" }]);
  await expect(rosa.page.getByText("Status: Interested")).toBeVisible();
});

test("an attendee's profile saves as they type, and a removed connection stays removed", async ({ db, newPerson }) => {
  const recruiter = await newPerson();
  const link = await recruiter.makeRecruiterBadge("Rosa Diaz", "Northwind");
  const maya = await newPerson();
  const user = { id: await db.addUser(), name: "Maya Okafor" };
  await continueWithLinkedIn(maya, user);
  await maya.page.getByRole("button", { name: "Create account" }).click();
  await maya.page.getByLabel("Program", { exact: true }).fill("Data Analytics");
  await maya.page.getByRole("checkbox", { name: "Resume" }).uncheck();
  await isSaved(maya);
  expect(await saved(db, "select role, name, program, share_resume from public.accounts where user_id = $1", user.id)).toEqual([
    { role: "attendee", name: "Maya Okafor", program: "Data Analytics", share_resume: false },
  ]);
  await maya.page.goto(link);
  await expect.poll(() => leads(db, user.id)).toHaveLength(1);
  await maya.page.goto("/connections");
  await maya.page.getByRole("button", { name: "Remove" }).click();
  await maya.page.getByRole("button", { name: "Remove" }).click(); // confirm
  await expect.poll(() => leads(db, user.id)).toEqual([]);
  await maya.page.reload();
  await isSaved(maya);
  await expect(maya.page.getByText("No connections yet")).toBeVisible();
});

test("a second tab's scan isn't lost by the first", async ({ db, newPerson }) => {
  const { rosa, user } = await savedRecruiter(db, newPerson);
  const jordan = await newPerson();
  const link = await jordan.makeAttendeeBadge({ name: "Jordan Lee" });
  const tab = await rosa.page.context().newPage(); // what a phone's camera does
  await tab.goto(link);
  await expect(tab.getByText("Connected with Jordan Lee")).toBeVisible();
  await notes(rosa).first().fill("Edited in the first tab");
  await expect(rosa.page.getByRole("row").filter({ hasText: "Jordan Lee" })).toBeVisible();
  await expect.poll(() => leads(db, user.id)).toHaveLength(2);
});

test("a device never mixes two LinkedIn accounts", async ({ db, newPerson }) => {
  const { rosa } = await savedRecruiter(db, newPerson);
  const other = { id: await db.addUser(), name: "Sam Park" };
  await rosa.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("sb-")).forEach((k) => localStorage.removeItem(k)));
  await rosa.page.reload();
  await expect(rosa.page.getByText("Your LinkedIn sign-in ended")).toBeVisible();
  rosa.supabase.linkedInUser = other;
  await rosa.page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(rosa.page.getByText("different LinkedIn account")).toBeVisible();
  await notes(rosa).fill("Still Rosa's");
  await rosa.page.waitForTimeout(2500); // longer than the save delay
  expect(await leads(db, other.id)).toEqual([]);
});

test("an account deleted elsewhere isn't uploaded again", async ({ db, newPerson }) => {
  const { rosa, user } = await savedRecruiter(db, newPerson);
  await db.pg.query("delete from auth.users where id = $1", [user.id]);
  await notes(rosa).fill("One more thing");
  await expect(rosa.page.getByText("Only on this device")).toBeVisible({ timeout: 10_000 });
  await expect(notes(rosa)).toHaveValue("One more thing");
  expect(await saved(db, "select 1 from public.accounts where user_id = $1", user.id)).toEqual([]);
});
