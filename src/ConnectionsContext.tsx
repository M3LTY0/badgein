import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { normalizeLinkedin, type SharedProfile } from "./lib/badgeLink";

export type RecruitmentStatus = "New" | "Interested" | "Follow up" | "Not interested";
/** `scannedYou`: this attendee scanned the employer's recruiter badge (arrived through the recruiter inbox). */
export type Connection = SharedProfile & { savedAt: number; status?: RecruitmentStatus; notes?: string; scannedYou?: boolean };
type Ctx = {
  connections: Connection[];
  add: (p: SharedProfile & { scannedYou?: boolean; savedAt?: number }) => void;
  remove: (id: string) => void;
  has: (id: string) => boolean;
  updateRecruitment: (id: string, changes: { status?: RecruitmentStatus; notes?: string }) => void;
};

export const CONNECTIONS_KEY = "badgein.connections";
/** Older versions set this after adding sample connections. Kept so signing out still clears it. */
export const DEMO_SEEDED_KEY = "badgein.demoSeeded";
const STORAGE_KEY = CONNECTIONS_KEY;

function load(): Connection[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    // The sample candidates ("demo-…") are no longer shown; drop any a device still has from before.
    return Array.isArray(parsed)
      ? parsed.filter(
          (c): c is Connection => c && typeof c === "object" && typeof c.id === "string" && typeof c.savedAt === "number" && !c.id.startsWith("demo-"),
        )
        // Links saved before LinkedIn links were checked: drop any that aren't a real-looking profile.
        .map((c) => ({ ...c, linkedin: normalizeLinkedin(typeof c.linkedin === "string" ? c.linkedin : "") }))
      : [];
  } catch {
    return [];
  }
}

const ConnectionsCtx = createContext<Ctx | null>(null);

// TODO(backend): connections are stored per browser. Save them to the employer's account so every
// recruiter on the booth sees the same list.
export function ConnectionsProvider({ children }: { children: ReactNode }) {
  const [connections, setConnections] = useState<Connection[]>(load);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(connections));
    } catch {
      /* ignore */
    }
  }, [connections]);

  // Scanning the same badge again refreshes its data and keeps its place in the list.
  const add: Ctx["add"] = (p) =>
    setConnections((list) =>
      list.some((c) => c.id === p.id)
        ? list.map((c) => (c.id === p.id ? { ...p, savedAt: c.savedAt, status: c.status, notes: c.notes, scannedYou: c.scannedYou || p.scannedYou } : c))
        : [{ ...p, savedAt: p.savedAt ?? Date.now() }, ...list]
    );
  const remove = (id: string) => setConnections((list) => list.filter((c) => c.id !== id));
  const has = (id: string) => connections.some((c) => c.id === id);
  const updateRecruitment: Ctx["updateRecruitment"] = (id, changes) =>
    setConnections((list) => list.map((c) => c.id === id ? { ...c, ...changes } : c));

  return (
    <ConnectionsCtx.Provider value={{ connections, add, remove, has, updateRecruitment }}>{children}</ConnectionsCtx.Provider>
  );
}

export function useConnections() {
  const ctx = useContext(ConnectionsCtx);
  if (!ctx) throw new Error("useConnections must be used inside ConnectionsProvider");
  return ctx;
}
