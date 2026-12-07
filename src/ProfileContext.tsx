import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { supabase } from "./lib/supabase";

export type ShareSettings = { resume: boolean; certs: boolean; linkedin: boolean };

export type ProfileData = {
  /** Stable badge ID, generated once and stored. This is what employers' saved connections are keyed on. */
  id: string;
  name: string; program: string; skills: string[]; certs: string[]; resume: string;
  linkedin: string;
  /** Profile picture URL from LinkedIn sign-in, or "". Shown on this device only (not in the badge QR). */
  photo: string;
  /** What the badge QR reveals. Name, program and skills are always shared. */
  share: ShareSettings;
};
type Ctx = { profile: ProfileData; update: (patch: Partial<ProfileData>) => void };

export const PROFILE_KEY = "badgein.profile";
const STORAGE_KEY = PROFILE_KEY;

const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);

// A new account starts with an empty profile. The name is filled in from the sign-up screen (see Welcome.tsx).
const defaults: ProfileData = {
  id: newId(),
  name: "",
  program: "",
  skills: [],
  certs: [],
  resume: "",
  linkedin: "",
  photo: "",
  share: { resume: true, certs: true, linkedin: true },
};

function load(): ProfileData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<ProfileData>;
      return { ...defaults, ...saved, share: { ...defaults.share, ...saved.share } };
    }
  } catch {
    /* storage unavailable or corrupt: fall back to defaults */
  }
  return defaults;
}

const ProfileCtx = createContext<Ctx | null>(null);

export function ProfileProvider({ children }: { children: ReactNode }) {
  // TODO(logic): persist to an API instead of (just) localStorage.
  const [profile, setProfile] = useState<ProfileData>(load);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
    } catch {
      /* ignore */
    }
  }, [profile]);
  const update = (patch: Partial<ProfileData>) => setProfile((p) => ({ ...p, ...patch }));

  // Signed in with LinkedIn: take the profile picture from that session. Done on every load because LinkedIn's
  // picture links expire after a while, and the session hands out a fresh one.
  useEffect(() => {
    let cancelled = false;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        const meta = data.session?.user.user_metadata;
        const raw = (meta?.picture ?? meta?.avatar_url) as unknown;
        if (cancelled || typeof raw !== "string") return;
        try {
          if (new URL(raw).protocol === "https:") setProfile((p) => (p.photo === raw ? p : { ...p, photo: raw }));
        } catch {
          /* not a URL: ignore */
        }
      })
      .catch(() => {
        /* no session or offline: keep whatever photo we had */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return <ProfileCtx.Provider value={{ profile, update }}>{children}</ProfileCtx.Provider>;
}

export function useProfile() {
  const ctx = useContext(ProfileCtx);
  if (!ctx) throw new Error("useProfile must be used inside ProfileProvider");
  return ctx;
}
