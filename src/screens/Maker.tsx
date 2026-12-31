import { useEffect, useMemo, useState } from "react";
import Scanner from "../components/Scanner";
import StickerLinkCopy from "../components/StickerLinkCopy";
import StickerWriter from "../components/StickerWriter";
import { continueWithLinkedIn } from "../lib/linkedin";
import { nfcSupported } from "../lib/nfc";
import { createStickerLink, isBadgeMaker } from "../lib/stickerBadges";
import { supabase } from "../lib/supabase";

type Access = "checking" | "signed-out" | "not-maker" | "maker";

/**
 * The badge station, for badgeIn's makers only (not linked from anywhere: open /maker directly). Sign in with
 * LinkedIn, scan an attendee's badge QR, then write it to a blank sticker. Supabase refuses to save badges for
 * anyone not on the badge makers list, so hiding this page isn't what keeps it locked.
 */
export default function Maker() {
  const [access, setAccess] = useState<Access>("checking");
  const [badge, setBadge] = useState<{ name: string; encoded: string } | null>(null);
  // One sticker link per scanned badge, shared by the NFC writer and the copy box, so using both doesn't save twice.
  const getUrl = useMemo(() => {
    if (!badge) return () => Promise.reject(new Error("No badge scanned."));
    let link: Promise<string> | null = null;
    return () => {
      link ??= createStickerLink(badge.encoded).catch((err) => {
        link = null; // let a retry try again
        throw err;
      });
      return link;
    };
  }, [badge]);

  useEffect(() => {
    const check = () =>
      supabase.auth.getSession().then(async ({ data }) => {
        if (!data.session) return setAccess("signed-out");
        setAccess((await isBadgeMaker()) ? "maker" : "not-maker");
      });
    check();
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT") check();
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const signOut = () => supabase.auth.signOut({ scope: "local" }).then(() => setAccess("signed-out"));

  return (
    <div className="flex flex-1 flex-col">
      <h2 className="text-[0.875rem] font-extrabold">Badge station</h2>
      <p className="mb-3 mt-1 text-[0.5625rem] text-slate-300">For badgeIn's makers: write attendees' badges to NFC stickers.</p>

      {access === "checking" && <p role="status" className="animate-pulse text-[0.625rem] text-slate-300">Checking access…</p>}

      {access === "signed-out" && (
        <button
          type="button"
          onClick={() => continueWithLinkedIn("/maker")}
          className="w-full rounded-lg bg-linkedin py-2.5 text-[0.6875rem] font-bold text-white transition hover:brightness-110"
        >
          Sign in with LinkedIn
        </button>
      )}

      {access === "not-maker" && (
        <div className="rounded-lg border border-line p-2.5 text-[0.5938rem] leading-snug text-slate-300">
          <p className="font-bold text-white">This account isn't a badge maker.</p>
          <p className="mt-1">Ask whoever runs badgeIn to add you to the makers list in Supabase.</p>
          <button type="button" onClick={signOut} className="mt-2 font-bold text-brand underline">Sign out</button>
        </div>
      )}

      {/* No Web NFC here (Samsung Internet, Firefox, iPhone): say so, but the copy-link route below still works. */}
      {access === "maker" && !nfcSupported() && (
        <p className="mb-2 rounded-lg border border-yellow-300/40 bg-yellow-300/10 p-2 text-[0.5625rem] leading-snug text-yellow-100">
          <b>This browser can't write stickers itself.</b> That needs Chrome on an Android phone with NFC on. You can still
          make the sticker link here and write it with the NFC Tools app.
        </p>
      )}

      {access === "maker" && (
        badge ? (
          <>
            {nfcSupported() && <StickerWriter key={badge.encoded} getUrl={getUrl} name={badge.name} />}
            <div className={nfcSupported() ? "mt-2" : ""}>
              <StickerLinkCopy key={badge.encoded} getUrl={getUrl} name={badge.name} canWriteHere={nfcSupported()} />
            </div>
            <button type="button" onClick={() => setBadge(null)} className="mt-2 w-full text-[0.625rem] font-bold text-brand underline">
              Scan the next badge
            </button>
          </>
        ) : (
          <>
            <p className="mb-2 text-[0.5938rem] leading-snug text-slate-300">
              Scan the attendee's badge QR (on their phone), then write it to a blank sticker.
            </p>
            <Scanner autoStart onProfile={(shared, encoded) => setBadge({ name: shared.name, encoded })} />
          </>
        )
      )}

      {access === "maker" && (
        <button type="button" onClick={signOut} className="mt-auto pt-3 text-[0.5625rem] text-slate-400 underline">Sign out of the badge station</button>
      )}
    </div>
  );
}
