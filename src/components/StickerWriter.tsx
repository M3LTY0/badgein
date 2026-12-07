import { useEffect, useRef, useState } from "react";
import { nfcErrorMessage, STICKER_CAPACITY, writeBadgeSticker } from "../lib/nfc";

type State = { kind: "idle" } | { kind: "waiting" } | { kind: "done"; locked: boolean } | { kind: "error"; text: string };

/** Size hint for a badge link: which common stickers it fits on. */
function fitText(length: number): { text: string; warn: boolean } {
  if (length <= STICKER_CAPACITY.NTAG213) return { text: "Fits any sticker.", warn: false };
  if (length <= STICKER_CAPACITY.NTAG215) return { text: "Fits NTAG215 and NTAG216 stickers.", warn: false };
  if (length <= STICKER_CAPACITY.NTAG216) return { text: "Too big for NTAG215. Needs an NTAG216 sticker.", warn: true };
  return { text: "Too big for common stickers. Remove a few skills or certifications first.", warn: true };
}

/** Writes one badge link to an NFC sticker (Chrome on Android). Shows progress, errors and the size check. */
export default function StickerWriter({ url, name }: { url: string; name: string }) {
  const [lock, setLock] = useState(true);
  const [state, setState] = useState<State>({ kind: "idle" });
  const abort = useRef<AbortController | null>(null);
  const fit = fitText(url.length);

  // Stop waiting for a sticker if this closes mid-write.
  useEffect(() => () => abort.current?.abort(), []);

  const write = async () => {
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setState({ kind: "waiting" });
    try {
      await writeBadgeSticker(url, { lock, signal: ctrl.signal });
      navigator.vibrate?.(60);
      setState({ kind: "done", locked: lock });
    } catch (err) {
      if (ctrl.signal.aborted) setState({ kind: "idle" });
      else setState({ kind: "error", text: nfcErrorMessage(err) });
    }
  };

  return (
    <div className="rounded-lg border border-line p-2 text-left">
      <p className="text-[0.625rem] font-bold text-white">Write {name ? `${name}'s` : "this"} badge to a sticker</p>
      <p className={`mt-0.5 text-[0.5rem] ${fit.warn ? "text-yellow-300" : "text-slate-400"}`}>
        {url.length} characters. {fit.text}
      </p>

      {state.kind === "waiting" ? (
        <div role="status" className="mt-2 rounded-lg bg-chip px-2 py-2.5 text-center">
          <p className="animate-pulse text-[0.625rem] font-bold text-brand">Hold a blank sticker to the back of this phone…</p>
          <button type="button" onClick={() => abort.current?.abort()} className="mt-1.5 text-[0.5312rem] text-slate-300 underline">
            Cancel
          </button>
        </div>
      ) : state.kind === "done" ? (
        <div role="status" className="mt-2 rounded-lg bg-green-500/15 px-2 py-2 text-center">
          <p className="text-[0.625rem] font-bold text-green-400">✓ Sticker written{state.locked ? " and locked" : ""}</p>
          <p className="mt-0.5 text-[0.5rem] text-slate-300">Any phone that taps it, iPhone included, opens this badge.</p>
          <button type="button" onClick={() => setState({ kind: "idle" })} className="mt-1.5 text-[0.5312rem] font-bold text-brand underline">
            Write another
          </button>
        </div>
      ) : (
        <>
          <label className="mt-2 flex cursor-pointer items-start gap-1.5 text-[0.5312rem] leading-snug text-slate-300">
            <input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} className="mt-0.5 h-3 w-3 accent-brand" />
            <span>
              Lock the sticker after writing (recommended). Stops anyone rewriting it with a different link. Can't be undone:
              after a profile change, use a new sticker.
            </span>
          </label>
          <button
            type="button"
            onClick={write}
            className="mt-2 w-full rounded-lg bg-brand py-2 text-[0.625rem] font-bold text-white transition hover:brightness-110"
          >
            Write sticker
          </button>
          {state.kind === "error" && (
            <p role="alert" className="mt-1.5 text-[0.5312rem] leading-snug text-red-400">{state.text}</p>
          )}
        </>
      )}
    </div>
  );
}
