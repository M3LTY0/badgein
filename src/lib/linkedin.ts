import { supabase } from "./supabase";

/** Sign in with LinkedIn. `returnTo` is where LinkedIn sends them back (must be allowed in Supabase's Redirect URLs). */
export async function continueWithLinkedIn(returnTo = "/welcome") {
  // Only the welcome screen turns a LinkedIn sign-in into an attendee account.
  if (returnTo === "/welcome") sessionStorage.setItem("badgein-linkedin", "1");
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "linkedin_oidc",
    options: { redirectTo: `${window.location.origin}${returnTo}` },
  });
  if (error) {
    sessionStorage.removeItem("badgein-linkedin");
    alert(error.message);
  }
}