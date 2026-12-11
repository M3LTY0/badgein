import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { useAccount } from "../AccountContext";
import { useConnections } from "../ConnectionsContext";
import { useProfile } from "../ProfileContext";
import { myInbox, readInbox, registerInbox } from "../lib/badgeInbox";
import { loadPending, sendPending } from "../lib/pendingConnections";

/**
 * Picks up everyone who scanned this person's badge (lib/badgeInbox.ts) and adds them to their connections, marked
 * "Scanned you". Runs on every screen while the app is open: every 10 seconds, paused while the app is in the
 * background, and straight away when it comes back. Renders nothing.
 */
export default function InboxSync() {
  const { account } = useAccount();
  const { profile } = useProfile();
  const { add } = useConnections();
  const latest = useRef({ account, profile, add });
  latest.current = { account, profile, add };
  const who = account ? `${account.role}:${account.createdAt}` : "";
  const { pathname } = useLocation();

  // People saved before this person had an account get their badge too, once there's one to send: an attendee's after
  // they've filled in the profile form (so it isn't just a name), a recruiter's straight away. Rechecked on every
  // screen change; each is tried up to 3 times.
  useEffect(() => {
    if (!who || pathname === "/welcome" || pathname === "/profile" || !loadPending().length) return;
    const me = myInbox(latest.current.account, latest.current.profile, { create: true });
    if (me) void sendPending(me);
  }, [who, pathname]);

  useEffect(() => {
    if (!who) return;
    const seen = new Set<string>();
    let registered = "";
    let busy = false;
    let stopped = false;
    const check = async () => {
      if (busy || stopped || document.hidden) return;
      const me = myInbox(latest.current.account, latest.current.profile);
      if (!me) return;
      busy = true;
      try {
        if (registered !== me.id) {
          if (!(await registerInbox(me.id, me.secret))) return;
          registered = me.id;
        }
        const scans = stopped ? null : await readInbox(me.id, me.secret);
        if (!scans || stopped) return;
        // Oldest first, so the newest ends up at the top of the list.
        for (const { shared, scannedAt } of [...scans].reverse()) {
          const key = `${shared.id}|${scannedAt}`;
          if (seen.has(key)) continue;
          seen.add(key);
          latest.current.add({ ...shared, scannedYou: true, savedAt: scannedAt });
        }
      } finally {
        busy = false;
      }
    };
    void check();
    const timer = window.setInterval(check, 10_000);
    const onVisible = () => void check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [who]);

  return null;
}
