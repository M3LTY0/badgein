import { readFile } from "node:fs/promises";
import { expect, test, type Person } from "../support/fixtures";

const pasteBadge = async (who: Person, link: string) => {
  await who.page.getByRole("button", { name: "Scan badge" }).click();
  const dialog = who.page.getByRole("dialog", { name: "Scan a badge" });
  await dialog.getByLabel("Badge link").fill(link);
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(dialog).toHaveCount(0);
};

test("recruiters need a company, and each role stays on its own screens", async ({ newPerson }) => {
  const { page } = await newPerson();
  await page.goto("/employer");
  await expect(page).toHaveURL("/welcome");
  await page.getByRole("radio", { name: "I'm recruiting" }).click();
  await page.getByLabel("Your name").fill("Rosa Diaz");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("alert")).toHaveText("Enter your company");
  await page.getByLabel("Company").fill("Northwind");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("No candidates yet")).toBeVisible();
  await page.goto("/badge");
  await expect(page).toHaveURL("/employer");
});

test("add candidates, filter, take notes, set a status and export", async ({ newPerson }) => {
  const maya = await newPerson();
  const mayaLink = await maya.makeAttendeeBadge({ name: "Maya Okafor", program: "Software Development, SAIT", skills: ["React"], linkedin: "linkedin.com/in/maya-okafor" });
  const jordan = await newPerson();
  const jordanLink = await jordan.makeAttendeeBadge({ name: "Jordan Lee", program: "Data Analytics", skills: ["SQL", "=1+1"] });

  const rosa = await newPerson();
  const { page } = rosa;
  await rosa.signUp("employer", "Rosa Diaz", "Northwind");
  await pasteBadge(rosa, mayaLink);
  await pasteBadge(rosa, jordanLink);
  const row = (name: string) => page.getByRole("row").filter({ hasText: name });
  await expect(row("Maya Okafor")).toContainText("Software Dev");
  await expect(row("Jordan Lee")).toContainText("Data Analytics");

  await page.getByRole("button", { name: "Software Dev" }).click();
  await expect(row("Jordan Lee")).toHaveCount(0);
  await page.getByRole("button", { name: "All", exact: true }).click();
  await page.getByLabel("Filter by skill").selectOption("SQL");
  await expect(row("Maya Okafor")).toHaveCount(0);
  await page.getByLabel("Filter by skill").selectOption("");

  await row("Maya Okafor").click();
  await page.getByRole("button", { name: "Mark interested" }).click();
  await page.getByLabel("Private notes").fill('Strong "React" project');
  await expect(row("Maya Okafor")).toContainText("Interested");
  await page.reload();
  await expect(row("Maya Okafor")).toContainText("Interested");

  // Scanning someone again refreshes their badge without losing the notes or status.
  await pasteBadge(rosa, mayaLink);
  await expect(page.getByRole("row")).toHaveCount(3); // header + 2
  await expect(page.getByLabel("Private notes")).toHaveValue('Strong "React" project');

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("badgein-candidates.csv");
  const csv = (await readFile(await file.path(), "utf8")).split("\r\n");
  expect(csv).toHaveLength(3);
  const line = csv.find((l) => l.includes("Maya Okafor"))!;
  expect(line).toContain('"Software Dev","React"');
  expect(line).toContain('"Interested","Strong ""React"" project","https://www.linkedin.com/in/maya-okafor","You scanned their badge"');
});

test("an attendee who scans a recruiter's badge shows up on the dashboard", async ({ newPerson }) => {
  const rosa = await newPerson();
  const link = await rosa.makeRecruiterBadge("Rosa Diaz", "Northwind");
  await rosa.page.getByRole("button", { name: "Internship" }).click();
  await rosa.inboxReady();

  const maya = await newPerson();
  await maya.makeAttendeeBadge({ name: "Maya Okafor", program: "Software Development" });
  await maya.page.goto(link);
  await expect(maya.page.getByText("They get your badge too.")).toBeVisible();
  await expect(maya.page.getByText("Recruiter", { exact: true })).toBeVisible();

  await rosa.page.getByRole("link", { name: "Dashboard" }).click();
  await rosa.checkInbox();
  await expect(rosa.page.getByRole("row").filter({ hasText: "Maya Okafor" })).toContainText("Scanned you");
});

test("recruiters who meet are listed apart from candidates", async ({ newPerson }) => {
  const sam = await newPerson();
  const link = await sam.makeRecruiterBadge("Sam Park", "Contoso");
  const rosa = await newPerson();
  await rosa.signUp("employer", "Rosa Diaz", "Northwind");
  await pasteBadge(rosa, link);
  await expect(rosa.page.getByRole("heading", { name: "Recruiters you've met (1)" })).toBeVisible();
  await expect(rosa.page.getByText("Sam Park")).toBeVisible();
  await expect(rosa.page.getByText("No candidates yet")).toBeVisible();
});

test("sharing a candidate by QR leaves out the recruiter's notes", async ({ newPerson }) => {
  const maya = await newPerson();
  const link = await maya.makeAttendeeBadge({ name: "Maya Okafor", skills: ["React"] });
  const rosa = await newPerson();
  await rosa.signUp("employer", "Rosa Diaz", "Northwind");
  await pasteBadge(rosa, link);
  await rosa.page.getByLabel("Private notes").fill("Secret note");
  await rosa.page.getByRole("button", { name: "Mark interested" }).click();
  await rosa.page.getByRole("button", { name: "Share via QR code" }).click();
  const qr = await rosa.page.getByRole("img", { name: "Maya Okafor's badge QR code" }).screenshot();

  const sam = await newPerson();
  await sam.pointCameraAt(qr);
  await sam.signUp("employer", "Sam Park", "Contoso");
  await sam.page.getByRole("button", { name: "Scan badge" }).click();
  await expect(sam.page.getByRole("row").filter({ hasText: "Maya Okafor" })).toContainText("New");
  await expect(sam.page.getByLabel("Private notes")).toHaveValue("");
});
