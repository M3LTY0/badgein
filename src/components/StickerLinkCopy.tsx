import { useEffect, useRef, useState } from "react";

type State = { kind: "idle" } | { kind: "saving" } | { kind: "ready"; url: string } | { kind: "error"; text: string };

/**
 * For browsers without Web NFC (Samsung Internet, Firefox, any iPhone): make the sticker link here, then write it
 * with an NFC app such as NFC Tools. `getUrl` saves the badge and returns the link; it runs once per badge.
 */
export default function StickerLinkCopy({ getUrl, name }: { getUrl: () => Promise<string>; name: string }) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const create = async () => {
    setState({ kind: "saving" });
    try {
      setState({ kind: "ready", url: await getUrl() });
    } catch (err) {
      setState({ kind: "error", text: err instanceof Error ? err.message : "Couldn't save the badge. Try again." });
    }
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      input.current?.select(); // clipboard blocked: select it so a long-press copy is one step
      return;
    }
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="rounded-lg border border-line p-2 text-left">
      <p className="text-[0.625rem] font-bold text-white">Sticker link for {name || "this badge"}</p>

      {state.kind === "ready" ? (
        <>
          <div className="mt-2 flex gap-1.5">
            <label className="min-w-0 flex-1">
              <span className="sr-only">Sticker link</span>
              <input
                ref={input}
                readOnly
                value={state.url}
                onFocus={(e) => e.target.select()}
                className="w-full rounded-lg border border-line bg-transparent px-2 py-1.5 text-[0.5625rem] text-white outline-none"
              />
            </label>
            <button
              type="button"
              onClick={() => copy(state.url)}
              className="shrink-0 rounded-lg bg-brand px-3 text-[0.5938rem] font-bold text-white transition hover:brightness-110"
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <ol className="mt-2 list-decimal space-y-0.5 pl-4 text-[0.5312rem] leading-snug text-slate-300">
            <li>Open <b className="text-white">NFC Tools</b> → <b className="text-white">Write</b> → <b className="text-white">Add a record</b> → <b className="text-white">URL / URI</b>.</li>
            <li>Paste the link (keep the https:// choice) and tap <b className="text-white">OK</b>.</li>
            <li>Tap <b className="text-white">Write</b> and hold the sticker to the phone.</li>
            <li>To lock it once it works: <b className="text-white">Other</b> → <b className="text-white">Lock tag</b>. Can't be undone.</li>
          </ol>
        </>
      ) : (
        <>
          <p className="mt-0.5 text-[0.5rem] leading-snug text-slate-400">
            This browser can't write stickers itself. Make the link here, then write it with the NFC Tools app.
          </p>
          <button
            type="button"
            disabled={state.kind === "saving"}
            onClick={create}
            className="mt-2 w-full rounded-lg bg-brand py-2 text-[0.625rem] font-bold text-white transition hover:brightness-110 disabled:opacity-60"
          >
            {state.kind === "saving" ? "Saving the badge…" : "Make sticker link"}
          </button>
          {state.kind === "error" && <p role="alert" className="mt-1.5 text-[0.5312rem] leading-snug text-red-400">{state.text}</p>}
        </>
      )}
    </div>
  );
}
