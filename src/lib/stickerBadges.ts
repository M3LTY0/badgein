// Short sticker links. An NTAG213 sticker holds about 130 characters, far less than a full badge link, so a sticker
// holds only `${site}/b/<code>`; the badge itself is saved in Supabase (see supabase/sticker-badges.sql).
// Only approved badge makers can save badges. Anyone can look one up by its exact code.
import { supabase } from "./supabase";
import { decodeShared, publicBase, type SharedProfile } from "./badgeLink";

const CODE = /^[0-9a-f]{16}$/;

export const stickerUrl = (code: string) => `${publicBase()}/b/${code}`;

/** The code in a sticker link (`…/b/<code>`), or null if it isn't one. */
export function stickerCodeFrom(raw: string): string | null {
  const m = raw.match(/\/b\/([0-9a-f]{16})(?=[/?#]|$)/);
  return m ? m[1] : null;
}

/** Is someone signed in with LinkedIn, and on the badge makers list? False on any error. */
export async function isBadgeMaker(): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return false;
  const { data: ok, error } = await supabase.rpc("is_badge_maker");
  return !error && ok === true;
}

/** Saves an encoded badge and returns its sticker link. Throws an Error with a message a person can act on. */
export async function createStickerLink(encoded: string): Promise<string> {
  const { data, error } = await supabase.rpc("create_sticker_badge", { payload: encoded });
  if (error) {
    if (error.code === "42501") throw new Error("This account isn't on the badge makers list, so it can't write stickers.");
    if (error.code === "PGRST202") throw new Error("Sticker links aren't set up in Supabase yet (run supabase/sticker-badges.sql).");
    throw new Error("Couldn't save the badge. Check the phone has signal or wifi, then try again.");
  }
  if (typeof data !== "string" || !CODE.test(data)) throw new Error("Couldn't save the badge. Try again.");
  return stickerUrl(data);
}

export type StickerLookup = { shared: SharedProfile; encoded: string } | "not-found" | "offline";

/** Looks up a sticker's badge. The saved data is treated as untrusted and checked like a scanned QR. */
export async function lookupSticker(code: string): Promise<StickerLookup> {
  if (!CODE.test(code)) return "not-found";
  const { data, error } = await supabase.rpc("get_sticker_badge", { badge_code: code });
  if (error) return "offline";
  if (typeof data !== "string") return "not-found";
  const shared = decodeShared(data);
  return shared ? { shared, encoded: data } : "not-found";
}
