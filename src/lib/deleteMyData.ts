// "Delete my data" (supabase/migrations/0004_resumes_and_deletion.sql): removes this person's copies from the database.
// The caller then signs out, which clears this browser.
import type { Account } from "../AccountContext";
import type { ProfileData } from "../ProfileContext";
import { myInbox } from "./badgeInbox";
import { removeResume } from "./resumes";
import { supabase } from "./supabase";

/** Throws if anything couldn't be deleted. Safe to run again. */
export async function deleteMyData(account: Account | null, profile: ProfileData): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const me = myInbox(account, profile);
  if (me) {
    const { error } = await supabase.rpc("delete_badge_data", { target_badge: me.id, inbox_secret: me.secret });
    // 42501 while signed in: the badge belongs to the account, so it goes with the account below.
    if (error && !(data.session && error.code === "42501")) throw new Error("Couldn't delete your badge data.");
  }
  if (data.session) {
    // The file goes first: the database refuses to delete the account while its file is still there.
    await removeResume();
    const { error } = await supabase.rpc("delete_my_account");
    if (error) throw new Error("Couldn't delete your account.");
  }
}
