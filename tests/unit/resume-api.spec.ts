import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { GET, POST } from "../../api/parse-resume";

const SITE = "https://badgein.test";
const RESUME = "Maya Okafor. Software Development Diploma, SAIT. Skills: React, Python, SQL.";
const parsed = { name: "Maya Okafor", program: "Software Development Diploma, SAIT", linkedin: "", skills: ["React"], certs: [] };

// A stand-in for the Anthropic API, so nothing here can use the real key or cost anything.
let anthropic: Server;
let asked: { messages: { content: string }[] }[] = [];
let fail = false;

test.beforeAll(async () => {
  anthropic = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      asked.push(JSON.parse(body));
      res.writeHead(fail ? 400 : 200, { "content-type": "application/json" });
      res.end(
        JSON.stringify(
          fail
            ? { type: "error", error: { type: "invalid_request_error", message: "no" } }
            : { id: "msg_1", type: "message", role: "assistant", model: "test", stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "text", text: JSON.stringify(parsed) }] },
        ),
      );
    });
  });
  await new Promise<void>((done) => anthropic.listen(0, "127.0.0.1", done));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(anthropic.address() as AddressInfo).port}`;
});
test.afterAll(() => anthropic.close());
test.beforeEach(() => {
  process.env.ANTHROPIC_API_KEY = "test-key-not-real";
  asked = [];
  fail = false;
});

let ip = 0;
const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(
    new Request(`${SITE}/api/parse-resume`, {
      method: "POST",
      headers: { origin: SITE, "x-forwarded-for": `10.0.0.${++ip}`, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

test("reads a resume", async () => {
  const res = await post({ text: RESUME, skills: ["React"], certs: [] });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual(parsed);
  expect(asked).toHaveLength(1);
  expect(asked[0].messages[0].content).toContain(RESUME);
});

test("says it isn't set up when there is no key, and never shows the key", async () => {
  expect(await GET(new Request(`${SITE}/api/parse-resume`)).text()).not.toContain("test-key-not-real");
  delete process.env.ANTHROPIC_API_KEY;
  expect(await GET(new Request(`${SITE}/api/parse-resume`)).json()).toMatchObject({ configured: false });
  expect((await post({ text: RESUME })).status).toBe(503);
});

test("other websites are refused", async () => {
  expect((await post({ text: RESUME }, { origin: "https://evil.test" })).status).toBe(403);
  expect((await post({ text: RESUME }, { origin: "" })).status).toBe(403);
  expect(asked).toHaveLength(0);
});

test("bad and oversized requests never reach the AI", async () => {
  expect((await post("not json")).status).toBe(400);
  expect((await post({ text: "too short" })).status).toBe(400);
  expect((await post({ text: "x".repeat(210 * 1024) })).status).toBe(413);
  expect(asked).toHaveLength(0);
});

test("long resumes are cut to 30,000 characters", async () => {
  await post({ text: "a".repeat(40_000) });
  expect(asked[0].messages[0].content.match(/a{100,}/)?.[0]).toHaveLength(30_000);
});

test("one address gets six requests a minute", async () => {
  const from = { "x-forwarded-for": "10.9.9.9" };
  for (let i = 0; i < 6; i++) expect((await post({ text: RESUME }, from)).status).toBe(200);
  expect((await post({ text: RESUME }, from)).status).toBe(429);
  expect((await post({ text: RESUME })).status).toBe(200); // someone else is unaffected
});

test("an AI failure is reported without details", async () => {
  fail = true;
  const res = await post({ text: RESUME });
  expect(res.status).toBe(502);
  expect(await res.json()).toEqual({ error: "could not parse resume" });
});
