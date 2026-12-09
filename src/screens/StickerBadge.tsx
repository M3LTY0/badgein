import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { lookupSticker } from "../lib/stickerBadges";

/**
 * What a tapped NFC sticker opens (`/b/<code>`). Looks the badge up, then shows it on the normal badge page, which
 * also connects a signed-in employer automatically.
 */
export default function StickerBadge() {
  const { code = "" } = useParams();
  const [result, setResult] = useState<"loading" | "not-found" | "offline" | string>("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setResult("loading");
    lookupSticker(code).then((r) => {
      if (live) setResult(typeof r === "string" ? r : r.encoded);
    });
    return () => {
      live = false;
    };
  }, [code, attempt]);

  if (result === "loading") {
    return <p role="status" className="my-auto animate-pulse text-center text-[0.6875rem] font-bold text-slate-300">Opening badge…</p>;
  }
  if (result === "not-found" || result === "offline") {
    return (
      <div className="my-auto text-center">
        <p className="text-[0.75rem] font-extrabold">{result === "offline" ? "Couldn't open this badge" : "Badge not found"}</p>
        <p className="mt-1.5 text-[0.5938rem] text-slate-300">
          {result === "offline" ? "Check you have signal or wifi, then try again." : "This sticker isn't linked to a badgeIn badge."}
        </p>
        {result === "offline" && (
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className="mt-3 text-[0.625rem] font-bold text-brand">
            Try again
          </button>
        )}
        <Link to="/" className="mt-3 block text-[0.625rem] font-bold text-brand">Go home</Link>
      </div>
    );
  }
  return <Navigate to={`/p#d=${result}`} replace />;
}
