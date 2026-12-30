import { supabase } from "./supabase";

const RETURNING = "badgein-linkedin";

/** Sign in with LinkedIn. `returnTo` is where LinkedIn sends them back (must be allowed in Supabase's Redirect URLs). */
export async function continueWithLinkedIn(returnTo = "/welcome") {
  // Coming back links this device to the account (AccountSync.tsx). Not for makers, who only need the badge station.
  if (returnTo !== "/maker") sessionStorage.setItem(RETURNING, "1");
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "linkedin_oidc",
    options: { redirectTo: `${window.location.origin}${returnTo}` },
  });
  if (error) {
    doneWithLinkedIn();
    alert(error.message);
  }
}

export function cameFromLinkedIn(): boolean {
  try {
    return window.location.pathname !== "/maker" && sessionStorage.getItem(RETURNING) === "1";
  } catch {
    return false;
  }
}

export function doneWithLinkedIn() {
  try {
    sessionStorage.removeItem(RETURNING);
  } catch {
    /* storage blocked: it was never set */
  }
}
