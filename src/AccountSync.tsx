import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ACCOUNT_KEY, useAccount } from "./AccountContext";
import { CONNECTIONS_KEY } from "./ConnectionsContext";
import { PROFILE_KEY } from "./ProfileContext";
import { hasUnsaved, linkDevice, SYNC_KEY, syncNow, type LinkResult, type SyncResult } from "./lib/accountSync";
import { useStored } from "./lib/deviceStore";
import { EMPLOYER_BADGE_KEY } from "./lib/employerBadge";
import { cameFromLinkedIn, continueWithLinkedIn, doneWithLinkedIn } from "./lib/linkedin";

type Ctx = {
  /** Null when this device isn't linked to a LinkedIn account. */
  status: SyncResult | "saving" | null;
  /** Coming back from LinkedIn: "checking" until we know whether they have a saved profile, then what we found. */
  arrival: "checking" | LinkResult | null;
  /** Save what's on this device to a LinkedIn account (signing in first if needed). */
  link: () => Promise<void>;
  /** Try to save everything now, before signing out. True if it's all saved. */
  finish: () => Promise<boolean>;
};
const SyncCtx = createContext<Ctx | null>(null);

const SAVE_DELAY = 1500; // wait for a pause in typing
const RETRY_EVERY = 60_000;
const REFRESH_AFTER = 30_000; // coming back to the app: look for other devices' changes, but not on every glance

export function AccountSyncProvider({ children }: { children: ReactNode }) {
  const { account } = useAccount();
  const linked = useStored(SYNC_KEY) !== null;
  const [result, setResult] = useState<SyncResult | "saving">("saving");
  const [arrival, setArrival] = useState<Ctx["arrival"]>(() => (cameFromLinkedIn() ? "checking" : null));
  const lastFull = useRef(0);

  const run = useCallback(async (full: boolean) => {
    if (full) lastFull.current = Date.now();
    const r = await syncNow({ full });
    if (r) setResult(r);
    return r;
  }, []);

  const arrived = useCallback((r: LinkResult) => {
    lastFull.current = Date.now();
    if (r.kind === "linked") setResult(hasUnsaved() ? "unsaved" : "saved");
    if (r.kind === "other-account") setResult("signed-out");
    setArrival(r);
  }, []);

  // Back from LinkedIn (once, and not for the "checking" that link() sets below).
  const started = useRef(arrival !== "checking");
  useEffect(() => {
    if (arrival !== "checking" || started.current) return;
    started.current = true;
    void linkDevice().then((r) => {
      doneWithLinkedIn();
      arrived(r);
    });
  }, [arrival, arrived]);

  // On opening the app, on coming back to it, and on getting signal back: catch up with the account.
  const active = linked && !!account && arrival !== "checking";
  useEffect(() => {
    if (!active) return;
    if (Date.now() - lastFull.current > REFRESH_AFTER || hasUnsaved()) void run(true);
    const onVisible = () => {
      if (!document.hidden && Date.now() - lastFull.current > REFRESH_AFTER) void run(true);
    };
    const onOnline = () => void run(true);
    const retry = window.setInterval(() => {
      if (!document.hidden && hasUnsaved()) void run(true);
    }, RETRY_EVERY);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      window.clearInterval(retry);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [active, run]);

  // Something changed on this device: save it.
  const changes = [useStored(ACCOUNT_KEY), useStored(PROFILE_KEY), useStored(CONNECTIONS_KEY), useStored(EMPLOYER_BADGE_KEY)];
  useEffect(() => {
    if (!active || !hasUnsaved()) return;
    setResult((r) => (r === "signed-out" ? r : "saving"));
    const timer = window.setTimeout(() => void run(false), SAVE_DELAY);
    return () => window.clearTimeout(timer);
  }, [active, run, ...changes]);

  const link = async () => {
    setArrival("checking");
    const r = await linkDevice(); // may already be signed in, from before accounts were saved
    arrived(r);
    if (r.kind === "not-signed-in") await continueWithLinkedIn();
  };

  const finish = async () => {
    if (!linked) return true;
    await Promise.race([run(false), new Promise((r) => setTimeout(r, 6000))]);
    return !hasUnsaved();
  };

  return <SyncCtx.Provider value={{ status: linked && account ? result : null, arrival, link, finish }}>{children}</SyncCtx.Provider>;
}

export function useAccountSync() {
  const ctx = useContext(SyncCtx);
  if (!ctx) throw new Error("useAccountSync must be used inside AccountSyncProvider");
  return ctx;
}
