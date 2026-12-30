import type { BrowserContext, Route } from "@playwright/test";
import type { Database } from "./database";
import { SUPABASE_URL } from "./env";

export type LinkedInUser = { id: string; name: string };

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");

/** Shaped like a Supabase sign-in token. Only this fake ever reads it. */
const tokenFor = (u: LinkedInUser) =>
  `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: u.id, name: u.name, role: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })}.${b64("test")}`;

const userFrom = (authorization = ""): LinkedInUser | null => {
  try {
    const claims = JSON.parse(Buffer.from(authorization.replace("Bearer ", "").split(".")[1], "base64url").toString());
    return claims.sub ? { id: claims.sub, name: claims.name } : null;
  } catch {
    return null; // the anon key
  }
};

const userJson = (u: LinkedInUser) => ({
  id: u.id,
  aud: "authenticated",
  role: "authenticated",
  email: `${u.id}@example.com`,
  app_metadata: { provider: "linkedin_oidc" },
  user_metadata: { name: u.name },
  created_at: "2026-01-01T00:00:00Z",
});

const HTTP_STATUS: Record<string, number> = { "42501": 403, PGRST202: 404 };

/** Answers one browser's Supabase traffic from the in-memory database. */
export class FakeSupabase {
  /** Names of the functions that have been called and succeeded, in order. */
  calls: string[] = [];
  /** Set to make Supabase unreachable, like a paused project or no signal. */
  down = false;
  /** Who LinkedIn says is signing in. */
  linkedInUser: LinkedInUser | null = null;

  constructor(private db: Database) {}

  async install(context: BrowserContext) {
    await context.route(`${SUPABASE_URL}/**`, (route) => this.handle(route));
  }

  /** Files are never kept: only whether each caller may touch them, which the database decides. */
  private async storage(route: Route, userId: string | null, headers: Record<string, string>) {
    const request = route.request();
    const [first, ...rest] = new URL(request.url()).pathname.slice("/storage/v1/object/".length).split("/");
    const refused = () => route.fulfill({ status: 400, json: { statusCode: "403", error: "Unauthorized", message: "refused" }, headers });
    try {
      if (first === "list") {
        const { prefix } = request.postDataJSON();
        const names = await this.db.file(userId, "list", rest[0], prefix);
        return await route.fulfill({ json: names.map((n) => ({ name: n.slice(prefix.length + 1) })), headers });
      }
      if (first === "sign" && request.method() === "POST") {
        const [bucket, ...path] = rest;
        if (!(await this.db.file(userId, "read", bucket, path.join("/"))).length) return await refused();
        return await route.fulfill({ json: { signedURL: `/object/sign/${rest.join("/")}?token=test` }, headers });
      }
      if (first === "sign") return await route.fulfill({ contentType: "text/html", body: "the resume", headers });
      if (request.method() === "DELETE") {
        for (const path of request.postDataJSON().prefixes) await this.db.file(userId, "remove", first, path);
        return await route.fulfill({ json: [], headers });
      }
      await this.db.file(userId, "write", first, rest.join("/"));
      return await route.fulfill({ json: { Id: "test", Key: rest.join("/") }, headers });
    } catch {
      return refused();
    }
  }

  private async handle(route: Route) {
    if (this.down) return route.abort("internetdisconnected");
    const request = route.request();
    const url = new URL(request.url());
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const user = userFrom(request.headers().authorization);

    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const fn = url.pathname.slice("/rest/v1/rpc/".length);
      try {
        const json = await this.db.rpc(user?.id ?? null, fn, request.postDataJSON() ?? {});
        this.calls.push(fn);
        return await route.fulfill({ json: json ?? null, headers });
      } catch (err) {
        const { code = "XX000", message } = err as { code?: string; message: string };
        return route.fulfill({ status: HTTP_STATUS[code] ?? 400, json: { code, message, details: null, hint: null }, headers });
      }
    }
    if (url.pathname.startsWith("/rest/v1/")) {
      try {
        const body = ["POST", "PATCH"].includes(request.method()) ? request.postDataJSON() : undefined;
        const rows = await this.db.table(user?.id ?? null, request.method(), url.pathname.slice("/rest/v1/".length), url.searchParams, body);
        return await route.fulfill({ json: rows, headers });
      } catch (err) {
        const { code = "XX000", message } = err as { code?: string; message: string };
        return route.fulfill({ status: HTTP_STATUS[code] ?? 400, json: { code, message, details: null, hint: null }, headers });
      }
    }
    if (url.pathname.startsWith("/storage/v1/object/")) return this.storage(route, user?.id ?? null, headers);
    // LinkedIn's sign-in page: agrees straight away and goes back to the app signed in.
    if (url.pathname === "/auth/v1/authorize" && this.linkedInUser) {
      const back = new URL(url.searchParams.get("redirect_to")!);
      back.hash = new URLSearchParams({
        access_token: tokenFor(this.linkedInUser),
        refresh_token: "test-refresh",
        expires_in: "3600",
        token_type: "bearer",
      }).toString();
      return route.fulfill({ contentType: "text/html", body: `<script>location.replace(${JSON.stringify(back.href)})</script>` });
    }
    if (url.pathname === "/auth/v1/user" && user) return route.fulfill({ json: userJson(user), headers });
    if (url.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers });

    // Not faked yet: say so loudly instead of guessing.
    return route.fulfill({ status: 501, json: { message: `tests/support/supabase.ts doesn't handle ${request.method()} ${url.pathname}` }, headers });
  }
}
