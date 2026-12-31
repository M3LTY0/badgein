import { expect, test } from "../support/fixtures";

const connectedTo = (name: string) => `✓ Connected with ${name}`;

test("sign up, fill in a profile and get a badge", async ({ newPerson }) => {
  const maya = await newPerson();
  const { page } = maya;
  await page.goto("/");
  await page.getByRole("link", { name: "Sign up manually" }).click();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("alert")).toHaveText("Enter your name");
  await maya.fillSignUp("attendee", "Maya Okafor");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Maya Okafor");

  await page.getByRole("combobox").first().selectOption("Python");
  await maya.addOwn("skill", "react"); // matches the listed spelling
  await maya.addOwn("skill", "Figma");
  await maya.fillProfile({ program: "Software Development, SAIT", certs: ["Cisco CCNA"], linkedin: "linkedin.com/in/maya-okafor" });

  await expect(page.getByRole("img", { name: "Badge QR code" })).toBeVisible();
  await expect(page.getByText("Shares: Skills · Certifications · LinkedIn")).toBeVisible();

  // Still there after closing and reopening, and it's what someone else sees.
  await page.reload();
  const visitor = await newPerson();
  await visitor.page.goto(await maya.badgeLink());
  await expect(visitor.page.getByRole("heading", { name: "Maya Okafor" })).toBeVisible();
  for (const text of ["Software Development, SAIT", "Python", "React", "Figma", "Cisco CCNA"]) await expect(visitor.page.getByText(text, { exact: true })).toBeVisible();
  await expect(visitor.page.getByRole("link", { name: "View LinkedIn" })).toHaveAttribute("href", "https://www.linkedin.com/in/maya-okafor");
});

test("switched-off details stay off the badge", async ({ newPerson }) => {
  const maya = await newPerson();
  await maya.signUp("attendee", "Maya Okafor");
  await maya.page.getByRole("checkbox", { name: "Certifications" }).uncheck();
  await maya.page.getByRole("checkbox", { name: "LinkedIn" }).uncheck();
  await maya.fillProfile({ certs: ["Cisco CCNA"], linkedin: "linkedin.com/in/maya-okafor" });
  const visitor = await newPerson();
  await visitor.page.goto(await maya.badgeLink());
  await expect(visitor.page.getByRole("heading", { name: "Maya Okafor" })).toBeVisible();
  await expect(visitor.page.getByText("Cisco CCNA")).toHaveCount(0);
  await expect(visitor.page.getByRole("link", { name: "View LinkedIn" })).toHaveCount(0);
});

test("a placeholder LinkedIn link has to be fixed first", async ({ newPerson }) => {
  const maya = await newPerson();
  const { page } = maya;
  await maya.signUp("attendee", "Maya Okafor");
  await page.getByLabel("LinkedIn profile").fill("linkedin.com/in/your-name");
  await page.getByRole("button", { name: "Get my badge" }).click();
  await expect(page.getByRole("alert")).toContainText("doesn't look like a LinkedIn profile link");
  await expect(page).toHaveURL("/profile");
});

test("a badge too big for a QR code says so", async ({ newPerson }) => {
  const maya = await newPerson();
  await maya.signUp("attendee", "Maya Okafor");
  const many = (kind: string) => Array.from({ length: 20 }, (_, i) => `${kind} ${i} `.padEnd(40, "x"));
  await maya.fillProfile({ skills: many("skill"), certs: many("cert") });
  await expect(maya.page.getByRole("alert")).toContainText("Too much on this badge");
});

test("continue with LinkedIn creates an account with that name", async ({ db, newPerson }) => {
  const maya = await newPerson();
  maya.supabase.linkedInUser = { id: await db.addUser(), name: "Maya Okafor" };
  await maya.page.goto("/");
  await maya.page.getByRole("button", { name: "Continue with LinkedIn" }).click();
  await expect(maya.page.getByLabel("Your name")).toHaveValue("Maya Okafor");
  await maya.page.getByRole("button", { name: "Create account" }).click();
  await expect(maya.page).toHaveURL("/profile");
  await expect(maya.page.getByLabel("Name", { exact: true })).toHaveValue("Maya Okafor");
});

test("scanning a badge with the camera connects both people", async ({ newPerson }) => {
  const maya = await newPerson();
  await maya.makeAttendeeBadge({ name: "Maya Okafor" });
  await maya.inboxReady();
  const qr = await maya.page.getByRole("img", { name: "Badge QR code" }).screenshot();

  const jordan = await newPerson();
  await jordan.makeAttendeeBadge({ name: "Jordan Lee" });
  await jordan.pointCameraAt(qr);
  await jordan.page.reload();
  await jordan.page.getByRole("link", { name: "Scan a badge" }).click();
  await expect(jordan.page.getByText(connectedTo("Maya Okafor"))).toBeVisible();
  await expect(jordan.page.getByText("They get your badge too.")).toBeVisible();

  await maya.checkInbox();
  await maya.page.getByRole("link", { name: "My connections (1)" }).click();
  const row = maya.page.getByRole("listitem").filter({ hasText: "Jordan Lee" }).first();
  await expect(row).toContainText("Scanned you");
});

test("without a camera, a badge link can be pasted", async ({ newPerson }) => {
  const maya = await newPerson();
  const link = await maya.makeAttendeeBadge({ name: "Maya Okafor" });
  const jordan = await newPerson();
  await jordan.makeAttendeeBadge({ name: "Jordan Lee" });
  await jordan.page.getByRole("link", { name: "Scan a badge" }).click();
  // No camera in the test browser, so the paste box is already showing.
  await expect(jordan.page.getByText("Couldn't open the camera")).toBeVisible();
  await jordan.page.getByLabel("Badge link").fill("https://example.com/not-a-badge");
  await jordan.page.getByRole("button", { name: "Add" }).click();
  await expect(jordan.page.getByRole("status")).toHaveText("That isn't a badgeIn code.");
  await jordan.page.getByLabel("Badge link").fill(link);
  await jordan.page.getByRole("button", { name: "Add" }).click();
  await expect(jordan.page.getByText(connectedTo("Maya Okafor"))).toBeVisible();
});

test("connecting still works when Supabase is down", async ({ newPerson }) => {
  const maya = await newPerson();
  const link = await maya.makeAttendeeBadge({ name: "Maya Okafor" });
  const jordan = await newPerson();
  jordan.supabase.down = true;
  await jordan.makeAttendeeBadge({ name: "Jordan Lee" });
  await jordan.page.goto(link);
  await expect(jordan.page.getByText(connectedTo("Maya Okafor"))).toBeVisible();
  await expect(jordan.page.getByText("They get your badge too.")).toHaveCount(0);
});

test("opening your own badge doesn't connect you to yourself", async ({ newPerson }) => {
  const maya = await newPerson();
  await maya.page.goto(await maya.makeAttendeeBadge({ name: "Maya Okafor" }));
  await expect(maya.page.getByText("This is your badge.")).toBeVisible();
  await maya.page.goto("/connections");
  await expect(maya.page.getByText("No connections yet")).toBeVisible();
});

test("a connection can be removed", async ({ newPerson }) => {
  const maya = await newPerson();
  const link = await maya.makeAttendeeBadge({ name: "Maya Okafor" });
  const jordan = await newPerson();
  await jordan.makeAttendeeBadge({ name: "Jordan Lee" });
  await jordan.page.goto(link);
  await expect(jordan.page.getByText(connectedTo("Maya Okafor"))).toBeVisible();
  await jordan.page.goto("/connections");
  await jordan.page.getByRole("button", { name: "Remove" }).click();
  await jordan.page.getByRole("button", { name: "Remove" }).click(); // confirm
  await expect(jordan.page.getByText("No connections yet")).toBeVisible();
});

test("a visitor who saves someone signs up, and both end up connected", async ({ newPerson }) => {
  const maya = await newPerson();
  const link = await maya.makeAttendeeBadge({ name: "Maya Okafor" });
  await maya.inboxReady();

  const visitor = await newPerson();
  await visitor.page.goto(link);
  await visitor.page.getByRole("button", { name: "Save connection" }).click();
  await expect(visitor.page.getByRole("status")).toContainText("One step to save Maya Okafor");
  await visitor.fillSignUp("attendee", "Jordan Lee");
  await expect(visitor.page.getByRole("status")).toContainText("✓ Saved Maya Okafor");
  await visitor.fillProfile({ program: "Data Analytics" });
  await expect(visitor.page.getByRole("link", { name: "My connections (1)" })).toBeVisible();

  await expect.poll(() => visitor.supabase.calls).toContain("send_to_recruiter");
  await expect(async () => {
    await maya.checkInbox();
    await expect(maya.page.getByRole("link", { name: "My connections (1)" })).toBeVisible({ timeout: 500 });
  }).toPass();
});

test("signing out wipes the device", async ({ newPerson }) => {
  const maya = await newPerson();
  await maya.makeAttendeeBadge({ name: "Maya Okafor" });
  maya.page.on("dialog", (d) => d.accept());
  await maya.page.getByRole("button", { name: "Sign out" }).click();
  await expect(maya.page.getByRole("link", { name: "Sign up manually" })).toBeVisible();
  expect(await maya.page.evaluate(() => JSON.stringify(localStorage))).not.toContain("Maya");
  await maya.page.goto("/badge");
  await expect(maya.page).toHaveURL("/welcome");
});
