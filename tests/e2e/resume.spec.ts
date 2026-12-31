import { expect, test } from "../support/fixtures";

const PDF = "test-data/sample-resume-jordan-lee.pdf";
const upload = "Upload resume (PDF)";

test("without the AI, a resume is read by keyword matching on the device", async ({ newPerson }) => {
  const jordan = await newPerson();
  await jordan.signUp("attendee", "J");
  await jordan.addOwn("skill", "Juggling");
  await jordan.page.getByLabel(upload).setInputFiles(PDF);
  await expect(jordan.page.getByRole("status")).toContainText("Read your resume (keyword match)");
  await expect(jordan.page.getByLabel("Name", { exact: true })).toHaveValue("Jordan Lee");
  await expect(jordan.page.getByLabel("Program", { exact: true })).not.toHaveValue("");
  await expect(jordan.page.getByRole("button", { name: "Remove Juggling" })).toBeVisible(); // added to, never replaced
  // Held, versus "currently studying for".
  await expect(jordan.page.getByRole("button", { name: "Remove AWS Certified Cloud Practitioner" })).toBeVisible();
  await expect(jordan.page.getByRole("button", { name: "Remove CompTIA Security+" })).toHaveCount(0);
  await expect(jordan.page.getByRole("button", { name: "Remove React" })).toBeVisible();
});

test("with the AI, its answer fills in the profile and only text is sent", async ({ newPerson }) => {
  const jordan = await newPerson();
  let sent = "";
  await jordan.page.route("**/api/parse-resume", (route) => {
    sent = route.request().postData() ?? "";
    return route.fulfill({ json: { name: "Jordan L.", program: "Welding", linkedin: "", skills: ["react", "Forklift"], certs: [] } });
  });
  await jordan.signUp("attendee", "J");
  await jordan.page.getByLabel(upload).setInputFiles(PDF);
  await expect(jordan.page.getByRole("status")).toContainText("Read your resume (with AI): filled in name, program; added 2 skills");
  await expect(jordan.page.getByLabel("Program", { exact: true })).toHaveValue("Welding");
  await expect(jordan.page.getByRole("button", { name: "Remove React" })).toBeVisible();
  expect(Object.keys(JSON.parse(sent)).sort()).toEqual(["certs", "skills", "text"]);
  expect(sent).not.toContain("%PDF");
});

test("files that can't be read get a clear message", async ({ newPerson }) => {
  const jordan = await newPerson();
  await jordan.signUp("attendee", "Jordan Lee");
  await jordan.page.getByLabel(upload).setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from("x") });
  await expect(jordan.page.getByRole("status")).toHaveText("Please upload a PDF.");
  await jordan.page.getByLabel(upload).setInputFiles({ name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf") });
  await expect(jordan.page.getByRole("status")).toContainText("Couldn't open that PDF");
});
