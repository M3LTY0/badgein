import { EVENT } from "./event";

/**
 * This fair's emergeX booth link (emergexUrl in events.ts), or "" if it has none or it isn't a real emergeX project
 * address (the button then hides). VITE_EMERGEX_BOOTH_URL replaces the address, for emergeX's practice and mock rounds.
 */
export function emergexBoothUrl(): string {
  if (!EVENT.emergexUrl) return "";
  const raw = import.meta.env.VITE_EMERGEX_BOOTH_URL || EVENT.emergexUrl;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.hostname === "emergex.dev" && u.pathname.startsWith("/projects/") ? u.toString() : "";
  } catch {
    return "";
  }
}
