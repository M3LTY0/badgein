import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { findEvent } from "./src/lib/events";

// The optional resume-parsing server (npm run api) listens here; the app calls it same-origin via /api.
const api = { "/api": "http://localhost:8787" };

export default defineConfig(({ mode }) => {
  // Stop the build if VITE_EVENT is misspelled, instead of publishing a site that can't load.
  findEvent(loadEnv(mode, process.cwd(), "VITE_").VITE_EVENT);
  return {
    plugins: [react(), tailwindcss()],
    server: { proxy: api },
    preview: { proxy: api },
  };
});
