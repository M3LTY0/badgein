// Resume PDFs (supabase/migrations/0004_resumes_and_deletion.sql). A signed-in student keeps one PDF in a private
// bucket and picks who can open it: recruiters they choose one by one, or any recruiter they connect with. The database decides who can open it, not this file.
import { useEffect, useState } from "react";
import { useAccountSync } from "../AccountSync";
import { supabase } from "./supabase";

const BUCKET = "resumes";
/** Same limit as the bucket. */
export const MAX_RESUME_BYTES = 5 * 1024 * 1024;
/** Long enough to open the file, short enough that a copied link soon stops working. */
const LINK_SECONDS = 60;
const pathFor = (userId: string) => `${userId}/resume.pdf`;

async function userId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

export async function saveResume(file: File): Promise<void> {
  const id = await userId();
  if (!id) throw new Error("Sign in with LinkedIn first.");
  if (file.size > MAX_RESUME_BYTES) throw new Error("That PDF is over 5 MB. Try a smaller file.");
  const { error } = await supabase.storage
    .from(BUCKET)
    // Some phones report no file type, and the bucket only takes PDFs.
    .upload(pathFor(id), new Blob([file], { type: "application/pdf" }), { upsert: true, contentType: "application/pdf", cacheControl: "0" });
  if (error) throw new Error("Couldn't save the PDF. Check your connection, then try again.");
}

/** Deletes the stored PDF. Does nothing if there isn't one. */
export async function removeResume(): Promise<void> {
  const id = await userId();
  if (!id) return;
  const { error } = await supabase.storage.from(BUCKET).remove([pathFor(id)]);
  if (error) throw new Error("Couldn't delete the PDF. Check your connection, then try again.");
}

export async function shareResume(recruiterBadgeId: string, on: boolean): Promise<void> {
  const id = await userId();
  if (!id) throw new Error("Sign in with LinkedIn first.");
  // "No" is saved too, so it holds when the general setting is "any recruiter I connect with".
  const { error } = await supabase.from("resume_shares").upsert({ user_id: id, recruiter_badge_id: recruiterBadgeId, allowed: on }, { onConflict: "user_id,recruiter_badge_id" });
  if (error) throw new Error("Couldn't change sharing. Check your connection, then try again.");
}

/** The general setting: any recruiter I connect with (true), or only the ones I pick (false). */
export async function setAutoShare(auto: boolean): Promise<void> {
  const id = await userId();
  if (!id) throw new Error("Sign in with LinkedIn first.");
  const { data, error } = await supabase.from("profiles").update({ resume_auto_share: auto }).eq("user_id", id).select("user_id");
  if (error || !data?.length) throw new Error("Couldn't change this setting. Check your connection, then try again.");
}

export type MyResume = {
  state: "loading" | "signed-out" | "none" | "saved" | "error";
  /** Any recruiter I connect with can open it, unless I said no to them. */
  auto: boolean;
  /** My answer for single recruiters, by badge id. */
  answers: Record<string, boolean>;
  reload: () => void;
};

const EMPTY = { auto: false, answers: {} as Record<string, boolean> };

/** Can this recruiter open it? */
export const isSharedWith = (r: Pick<MyResume, "auto" | "answers">, recruiterBadgeId: string) => r.answers[recruiterBadgeId] ?? r.auto;

/** The signed-in student's stored PDF and who can open it. */
export function useMyResume(): MyResume {
  const [value, setValue] = useState<Omit<MyResume, "reload">>({ ...EMPTY, state: "loading" });
  const [turn, setTurn] = useState(0);
  // Until this device is linked to their LinkedIn account there is nowhere to keep a resume.
  const linked = useAccountSync().status !== null;
  useEffect(() => {
    let stopped = false;
    void (async () => {
      const id = await userId();
      if (!id || !linked) return { ...EMPTY, state: "signed-out" as const };
      const [files, shares, me] = await Promise.all([
        supabase.storage.from(BUCKET).list(id),
        supabase.from("resume_shares").select("recruiter_badge_id, allowed"),
        supabase.from("profiles").select("resume_auto_share").eq("user_id", id).maybeSingle(),
      ]);
      if (files.error || shares.error || me.error) return { ...EMPTY, state: "error" as const };
      return {
        state: files.data.some((f) => f.name === "resume.pdf") ? ("saved" as const) : ("none" as const),
        auto: me.data?.resume_auto_share === true,
        answers: Object.fromEntries(shares.data.map((s) => [String(s.recruiter_badge_id), s.allowed === true])),
      };
    })()
      .catch(() => ({ ...EMPTY, state: "error" as const }))
      .then((v) => {
        if (!stopped) setValue(v);
      });
    return () => {
      stopped = true;
    };
  }, [turn, linked]);
  return { ...value, reload: () => setTurn((n) => n + 1) };
}

/** Recruiters: which candidates' resumes are open to me, as badge id -> file path. Null if it couldn't be checked. */
export async function resumesSharedWithMe(): Promise<Map<string, string> | null> {
  if (!(await userId())) return new Map();
  const { data, error } = await supabase.rpc("resumes_shared_with_me");
  if (error || !Array.isArray(data)) return null;
  return new Map((data as { badge_id: string; path: string }[]).map((r) => [r.badge_id, r.path]));
}

/** Opens a shared resume in a new tab through a link that expires. False if the student has stopped sharing it. */
export async function openResume(path: string): Promise<boolean> {
  // Opened before the request: browsers block tabs that open later than the tap.
  const tab = window.open("", "_blank");
  if (tab) tab.opener = null;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, LINK_SECONDS);
  if (error || !data?.signedUrl) {
    tab?.close();
    return false;
  }
  if (tab) tab.location.replace(data.signedUrl);
  else window.location.assign(data.signedUrl);
  return true;
}
