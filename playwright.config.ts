import { defineConfig, devices } from "@playwright/test";
import { APP_ENV, APP_URL, PORT } from "./tests/support/env";

const OUT = "node_modules/.cache/badgein-test-dist";

export default defineConfig({
  testDir: "tests",
  outputDir: "test-results",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: APP_URL, trace: "on-first-retry" },
  projects: [
    // No browser: the badge format, the resume API and the database rules.
    { name: "logic", testDir: "tests/unit" },
    { name: "sql", testDir: "tests/sql" },
    { name: "app", testDir: "tests/e2e", use: { ...devices["Desktop Chrome"], permissions: ["clipboard-read", "clipboard-write"] } },
  ],
  // A production build of the app, pointed at an address that can't exist instead of the live Supabase project.
  webServer: {
    command: `npx vite build --logLevel warn --outDir ${OUT} --emptyOutDir && npx vite preview --outDir ${OUT} --port ${PORT} --strictPort`,
    url: APP_URL,
    env: APP_ENV,
    timeout: 120_000,
    // Never reuse whatever is on the port: it could be a build that talks to the live project.
    reuseExistingServer: false,
  },
});
