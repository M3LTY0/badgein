// Local runner for the resume-parsing API (api/parse-resume.ts), the same code Vercel runs in production.
//
//   npm run api        (reads ANTHROPIC_API_KEY from .env, see .env.example)
//
// The Vite dev/preview server proxies /api to this process, so the app calls it same-origin.
// If this isn't running, the app quietly falls back to keyword matching in the browser.
// Needs Node 22.18 or later, which can import the .ts file directly.
import http from "node:http";
import { POST } from "../api/parse-resume.ts";

const PORT = Number(process.env.PORT ?? 8787);
const MAX_BODY = 200 * 1024;

http
  .createServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== "/api/parse-resume") {
      res.writeHead(404, { "content-type": "application/json" }).end(JSON.stringify({ error: "not found" }));
      return;
    }
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > MAX_BODY) {
        res.writeHead(413, { "content-type": "application/json", connection: "close" });
        res.end(JSON.stringify({ error: "request too large" }), () => req.destroy());
        return;
      }
      chunks.push(c);
    }
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
    const response = await POST(
      new Request(`http://${req.headers.host ?? "localhost"}${req.url}`, { method: "POST", headers, body: Buffer.concat(chunks) }),
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  })
  .listen(PORT, () =>
    console.log(`resume API on http://localhost:${PORT}${process.env.ANTHROPIC_API_KEY ? "" : "  (NO API KEY SET: answers 503)"}`),
  );
