import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { CONNECTIONS_KEY, DEMO_SEEDED_KEY } from "./ConnectionsContext";
import { PROFILE_KEY } from "./ProfileContext";
import { EMPLOYER_BADGE_KEY } from "./lib/employerBadge";
import { INBOX_KEY } from "./lib/badgeInbox";
import { SYNC_KEY } from "./lib/accountSync";
import { readItem, removeItem, useStored, writeItem } from "./lib/deviceStore";
import { PENDING_KEY } from "./lib/pendingConnections";
import { supabase } from "./lib/supabase";

export type Role = "attendee" | "employer";

/**
 * The one account on this browser. It lives in localStorage, so it works offline and anyone using this device can use
 * it. Someone who signs in with LinkedIn also has it saved to their account (lib/accountSync.ts).
 */
export type Account = { role: Role; name: string; /** Company, for employers. */ org: string; createdAt: number };

type Ctx = {
  account: Account | null;
  createAccount: (a: Omit<Account, "createdAt">) => void;
  /** Clears everything saved on this device (account, profile, connections), then reloads. A LinkedIn account keeps its copy. */
  signOut: () => Promise<void>;
};

export const ACCOUNT_KEY = "badgein.account";
const MAX = 80;

/** Where each role lands after signing in. */
export const homeFor = (role: Role) => (role === "employer" ? "/employer" : "/badge");

function parse(raw: string | null): Account | null {
  try {
    if (!raw) return null;
    const a = JSON.parse(raw);
    if (!a || typeof a !== "object" || (a.role !== "attendee" && a.role !== "employer") || typeof a.name !== "string" || !a.name) return null;
    return {
      role: a.role,
      name: a.name.slice(0, MAX),
      org: typeof a.org === "string" ? a.org.slice(0, MAX) : "",
      createdAt: typeof a.createdAt === "number" ? a.createdAt : Date.now(),
    };
  } catch {
    return null; // storage unavailable or corrupt: treat as signed out
  }
}

export const loadAccount = () => parse(readItem(ACCOUNT_KEY));

const AccountCtx = createContext<Ctx | null>(null);

export function AccountProvider({ children }: { children: ReactNode }) {
  const raw = useStored(ACCOUNT_KEY);
  const account = useMemo(() => parse(raw), [raw]);

  // Signing out in one tab signs out the rest. Reload, so nothing of the last person's stays in this tab's memory.
  const had = useRef(false);
  useEffect(() => {
    if (had.current && !account) window.location.assign("/");
    had.current = !!account;
  }, [account]);

  const createAccount: Ctx["createAccount"] = (a) => {
    const next: Account = { role: a.role, name: a.name.trim().slice(0, MAX), org: a.org.trim().slice(0, MAX), createdAt: Date.now() };
    writeItem(ACCOUNT_KEY, JSON.stringify(next));
  };

  const signOut = async () => {
    // End the LinkedIn session on this device only. Don't wait long: offline, clearing it below is enough.
    await Promise.race([supabase.auth.signOut({ scope: "local" }).catch(() => {}), new Promise((r) => setTimeout(r, 2000))]);
    // The sync record goes first, so a save still in progress stops instead of writing anything back.
    for (const k of [SYNC_KEY, ACCOUNT_KEY, PROFILE_KEY, CONNECTIONS_KEY, DEMO_SEEDED_KEY, EMPLOYER_BADGE_KEY, INBOX_KEY, PENDING_KEY]) removeItem(k);
    try {
      // Also forget the LinkedIn sign-in (Supabase keeps it under "sb-..." keys), so the next person on this device
      // doesn't inherit its name or photo.
      for (const k of Object.keys(localStorage)) if (k.startsWith("sb-")) localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
    // A full reload resets every context's in-memory copy too.
    window.location.assign("/");
  };

  return <AccountCtx.Provider value={{ account, createAccount, signOut }}>{children}</AccountCtx.Provider>;
}

export function useAccount() {
  const ctx = useContext(AccountCtx);
  if (!ctx) throw new Error("useAccount must be used inside AccountProvider");
  return ctx;
}
