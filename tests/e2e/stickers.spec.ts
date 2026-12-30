import { expect, test, type Person } from "../support/fixtures";

const signInAsMaker = async (who: Person, id: string) => {
  who.supabase.linkedInUser = { id, name: "Kim Maker" };
  await who.page.goto("/maker");
  await who.page.getByRole("button", { name: "Sign in with LinkedIn" }).click();
};

test("a maker makes a sticker, and tapping it connects people", async ({ db, newPerson }) => {
  const maya = await newPerson();
  const badge = await maya.makeAttendeeBadge({ name: "Maya Okafor" });

  const kim = await newPerson();
  await signInAsMaker(kim, await db.addUser({ maker: true }));
  await kim.page.getByLabel("Badge link").fill(badge);
  await kim.page.getByRole("button", { name: "Add" }).click();
  await kim.page.getByRole("button", { name: "Make sticker link" }).click();
  const sticker = await kim.page.getByLabel("Sticker link").inputValue();
  const path = sticker.match(/\/b\/[0-9a-f]{16}$/)?.[0];
  expect(path, sticker).toBeTruthy();

  const rosa = await newPerson();
  await rosa.signUp("employer", "Rosa Diaz", "Northwind");
  await rosa.page.goto(path!);
  await expect(rosa.page.getByText("✓ Connected with Maya Okafor")).toBeVisible();
});

test("an Android maker writes and locks the sticker from the browser", async ({ db, newPerson }) => {
  const maya = await newPerson();
  const badge = await maya.makeAttendeeBadge({ name: "Maya Okafor" });
  const kim = await newPerson();
  await kim.page.addInitScript(() => {
    const log: string[] = ((window as any).nfcLog = []);
    (window as any).NDEFReader = class {
      async write(m: { records: { data: string }[] }) { log.push(m.records[0].data); }
      async makeReadOnly() { log.push("locked"); }
    };
  });
  await signInAsMaker(kim, await db.addUser({ maker: true }));
  await kim.page.getByLabel("Badge link").fill(badge);
  await kim.page.getByRole("button", { name: "Add" }).click();
  await kim.page.getByRole("button", { name: "Write sticker" }).click();
  await expect(kim.page.getByText("✓ Sticker written and locked")).toBeVisible();
  expect(await kim.page.evaluate(() => (window as any).nfcLog)).toEqual([expect.stringMatching(/\/b\/[0-9a-f]{16}$/), "locked"]);
});

test("someone who isn't a maker is turned away", async ({ db, newPerson }) => {
  const visitor = await newPerson();
  await signInAsMaker(visitor, await db.addUser());
  await expect(visitor.page.getByText("This account isn't a badge maker.")).toBeVisible();
  await visitor.page.getByRole("button", { name: "Sign out" }).click();
  await expect(visitor.page.getByRole("button", { name: "Sign in with LinkedIn" })).toBeVisible();
});

test("unknown stickers and lost signal get different messages", async ({ newPerson }) => {
  const visitor = await newPerson();
  await visitor.page.goto(`/b/${"0".repeat(16)}`);
  await expect(visitor.page.getByText("Badge not found")).toBeVisible();
  visitor.supabase.down = true;
  await visitor.page.goto(`/b/${"1".repeat(16)}`);
  await expect(visitor.page.getByText("Couldn't open this badge")).toBeVisible();
  visitor.supabase.down = false;
  await visitor.page.getByRole("button", { name: "Try again" }).click();
  await expect(visitor.page.getByText("Badge not found")).toBeVisible();
});
