import { useAccountSync } from "../AccountSync";

/**
 * Says whether this device's data is saved to a LinkedIn account, and offers to save it if not. `px` for the employer
 * dashboard, which is sized in px (see index.css); the phone screens use rem.
 */
export default function SaveStatus({ what, px = false, className = "" }: { what: string; px?: boolean; className?: string }) {
  const { status, arrival, link } = useAccountSync();
  const text = px ? "text-[10px]" : "text-[0.5625rem]";
  const busy = arrival === "checking";

  if (status && status !== "signed-out") {
    return (
      <p role="status" className={`${text} leading-snug text-slate-300 ${className}`}>
        {status === "saved" && <><span className="text-green-400">✓</span> Saved to your LinkedIn account</>}
        {status === "saving" && "Saving to your account…"}
        {status === "unsaved" && "Saved on this device. We'll save it to your account as soon as we can reach it."}
      </p>
    );
  }
  return (
    <div className={`flex items-center justify-between gap-2 rounded-lg border border-line px-2.5 py-2 ${className}`}>
      <p className={`${text} leading-snug text-slate-300`}>
        {arrival !== null && arrival !== "checking" && arrival.kind === "other-account"
          ? "This device is saving to a different LinkedIn account. Sign out first to switch."
          : status === "signed-out"
            ? `Your LinkedIn sign-in ended. Sign in again to keep saving ${what}.`
            : `Only on this device. Save ${what} to your LinkedIn account so you don't lose it.`}
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() => void link()}
        className={`flex-none rounded-md bg-linkedin px-2.5 py-1.5 ${text} font-bold text-white transition hover:brightness-110 disabled:opacity-60`}
      >
        {busy ? "Checking…" : status === "signed-out" ? "Sign in" : "Save"}
      </button>
    </div>
  );
}
