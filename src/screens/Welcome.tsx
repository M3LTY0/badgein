import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate } from "react-router-dom";
import { homeFor, useAccount, type Role } from "../AccountContext";
import { useAccountSync } from "../AccountSync";
import { useProfile } from "../ProfileContext";
import { startSync } from "../lib/accountSync";
import { loadPending, pendingLabel } from "../lib/pendingConnections";
import { supabase } from "../lib/supabase";
import { continueWithLinkedIn } from "../lib/linkedin";

const inputCls = "w-full bg-transparent text-[0.6562rem] text-white outline-none placeholder:text-slate-500";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block rounded-lg border border-line px-2 py-1.5">
      <span className="block text-[0.5rem] text-slate-400">{label}</span>
      {children}
    </label>
  );
}

const ROLES: { value: Role; label: string }[] = [
  { value: "attendee", label: "I'm attending" },
  { value: "employer", label: "I'm recruiting" },
];

/** Create the account for this device. With LinkedIn it is saved to their account too; with just a name it stays here. */
export default function Welcome() {
  const justCreated = useRef(false);
  const { account, createAccount } = useAccount();
  const { update } = useProfile();
  const { arrival, link } = useAccountSync();
  const [role, setRole] = useState<Role>("attendee");
  const [name, setName] = useState("");
  const [org, setOrg] = useState("");
  const [error, setError] = useState("");
  // Came here from "Save connection" on someone's badge.
  const [saving] = useState(() => pendingLabel(loadPending()));

  // Coming back from LinkedIn (AccountSync.tsx) without a saved profile: fill in the name, and they pick a role.
  const signedIn = arrival !== null && arrival !== "checking" && arrival.kind === "new" ? arrival : null;
  useEffect(() => {
    if (signedIn?.name) setName((n) => n || signedIn.name);
  }, [signedIn]);

  if (arrival === "checking") return <p role="status" className="my-auto animate-pulse text-center text-[0.6875rem] text-slate-300">Looking for your saved profile…</p>;

  // Someone who is already signed in just gets sent home. Someone who has just signed up lands on the profile screen
  // to fill it in (attendees) or on the dashboard (employers).
  if (account) {
    const to = justCreated.current && account.role === "attendee" ? "/profile" : homeFor(account.role);
    return <Navigate to={to} replace state={justCreated.current && saving ? { savedName: saving } : undefined} />;
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    const o = org.trim();
    if (!n) return setError("Enter your name");
    if (role === "employer" && !o) return setError("Enter your company");
    if (signedIn) startSync(signedIn.userId);
    // Just a name: forget any LinkedIn sign-in left on this device, so "Save" later asks whose account to use.
    else void supabase.auth.signOut({ scope: "local" }).catch(() => {});
    if (role === "attendee") update({ name: n });
    justCreated.current = true;
    createAccount({ role, name: n, org: role === "employer" ? o : "" });
  };

  return (
    <form onSubmit={submit} className="flex flex-1 flex-col" noValidate>
      {saving && (
        <div role="status" className="mb-3 rounded-xl border border-brand/40 bg-brand/15 px-3 py-2.5">
          <p className="text-[0.6875rem] font-extrabold text-white">One step to save {saving}</p>
          <p className="mt-0.5 text-[0.5625rem] leading-snug text-slate-200">
            Create your account and they'll be waiting {role === "employer" ? "on your dashboard" : "in My connections"}.
          </p>
        </div>
      )}
      <h2 className="text-[0.875rem] font-extrabold">Create your account</h2>
      <p className="mb-3 mt-1 text-[0.5625rem] leading-snug text-slate-300">
        {signedIn ? "Saved to your LinkedIn account, so it's there on your next device." : "No password needed. With just a name, your account is kept in this browser only. LinkedIn saves it."} When you connect with someone, a copy of your badge is
        sent to them through our database.{" "}
        {/* New tab, so what's typed here isn't lost. */}
        <Link to="/privacy" target="_blank" className="font-bold text-brand">Privacy</Link>
      </p>

      {signedIn?.failed && (
        <p role="alert" className="mb-2 text-[0.5625rem] leading-snug text-yellow-100">
          We couldn't check for a saved profile. If you've used badgeIn before,{" "}
          <button type="button" onClick={() => void link()} className="font-bold underline">try again</button> first.
        </p>
      )}
      {arrival !== null && arrival.kind === "not-signed-in" && (
        <p role="alert" className="mb-2 text-[0.5625rem] leading-snug text-yellow-100">LinkedIn sign-in didn't finish. Try again, or sign up with your name.</p>
      )}

      <div className="mb-2 flex overflow-hidden rounded-lg border border-line" role="radiogroup" aria-label="Account type">
        {ROLES.map((r) => (
          <button
            key={r.value}
            type="button"
            role="radio"
            aria-checked={role === r.value}
            onClick={() => { setRole(r.value); setError(""); }}
            className={`flex-1 py-2 text-[0.5938rem] font-bold transition-colors ${role === r.value ? "bg-brand text-white" : "bg-chip text-slate-300 hover:bg-line"}`}
          >
            {r.label}
          </button>
        ))}
      </div>

      <div className="space-y-2">
        <Field label="Your name">
          <input className={inputCls} value={name} maxLength={80} autoComplete="name" placeholder="Alex Morgan" onChange={(e) => { setName(e.target.value); setError(""); }} />
        </Field>
        {role === "employer" && (
          <Field label="Company">
            <input className={inputCls} value={org} maxLength={80} autoComplete="organization" placeholder="Northwind Tech" onChange={(e) => { setOrg(e.target.value); setError(""); }} />
          </Field>
        )}
      </div>

      {error && <p role="alert" className="mt-2 text-[0.5625rem] text-red-400">{error}</p>}

      <button type="submit" className="mt-3 w-full rounded-lg bg-brand py-2.5 text-[0.6875rem] font-bold text-white transition hover:brightness-110">
        Create account
      </button>
      {!signedIn && (
        <button
          type="button"
          onClick={() => void continueWithLinkedIn()}
          className="mt-2 w-full rounded-lg bg-linkedin py-2.5 text-[0.6875rem] font-bold text-white transition hover:brightness-110"
        >
          Continue with LinkedIn
        </button>
      )}
    </form>
  );
}