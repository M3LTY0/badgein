export const PORT = 4190;
export const APP_URL = `http://localhost:${PORT}`;

/**
 * Stand-in for the Supabase project. `.invalid` is reserved and never resolves (RFC 2606), so even a request that
 * slipped past the fake in supabase.ts could not reach a real database.
 */
export const SUPABASE_URL = "https://badgein-test.invalid";

/** Settings the test build is made with. These win over anything in a local .env file. */
export const APP_ENV = {
  VITE_SUPABASE_URL: SUPABASE_URL,
  VITE_SUPABASE_ANON_KEY: "test-anon-key",
  VITE_PUBLIC_URL: APP_URL,
  VITE_EMERGEX_BOOTH_URL: "",
  VITE_RESUME_API: "/api/parse-resume",
};
