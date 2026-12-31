import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import ShareResumeButton from "../components/ShareResumeButton";
import { useAccount } from "../AccountContext";
import { useConnections } from "../ConnectionsContext";
import { useProfile } from "../ProfileContext";
import { isEmployerBadge, parseBadgeLink } from "../lib/badgeLink";
import { myInbox, sendMyBadge } from "../lib/badgeInbox";
import { hasEmployerBadge, loadEmployerBadge } from "../lib/employerBadge";
import { addPending } from "../lib/pendingConnections";
import { useMyResume } from "../lib/resumes";

/**
 * What opens when someone scans a badge with their phone's own camera, taps a badge's NFC sticker (on iPhone this
 * always opens in Safari), or after an in-app scan.
 */
export default function PublicProfile() {
  const { hash, state } = useLocation();
  const navigate = useNavigate();
  // Opened from My connections (not a scan): look, but don't send anything.
  const fromList = (state as { fromList?: boolean } | null)?.fromList === true;
  const { account } = useAccount();
  const { add, has } = useConnections();
  const { profile } = useProfile();
  const resume = useMyResume();
  const parsed = parseBadgeLink(hash);
  // Who was just connected, by id, so opening another badge on the same page doesn't keep the old banner.
  const [justConnected, setJustConnected] = useState({ id: "", name: "" });

  // Anyone with an account (employer or attendee) who taps or scans a badge is connected straight away: no "Save"
  // button to find. Not for someone opening their own badge.
  const myId =
    account?.role === "attendee" ? profile.id : account?.role === "employer" && hasEmployerBadge() ? loadEmployerBadge().id : "";
  const own = !!parsed && !!myId && parsed.shared.id === myId;
  const autoId = account && parsed && !own && !has(parsed.shared.id) ? parsed.shared.id : "";
  useEffect(() => {
    if (!autoId || !parsed) return;
    add(parsed.shared);
    setJustConnected({ id: parsed.shared.id, name: parsed.shared.name });
    navigator.vibrate?.(50);
  }, [autoId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Two-way: whoever opens a badge (attendee or recruiter) sends their own badge to its owner, who gets them too
  // (lib/badgeInbox.ts). Once per badge per visit; sending again only refreshes it.
  const targetId = account && parsed && !own && !fromList ? parsed.shared.id : "";
  const sentTo = useRef("");
  const [sharedWith, setSharedWith] = useState("");
  useEffect(() => {
    if (!targetId || sentTo.current === targetId) return;
    const me = myInbox(account, profile, { create: true });
    if (!me) return;
    sentTo.current = targetId;
    void sendMyBadge(targetId, me).then((ok) => {
      if (ok) setSharedWith(targetId);
    });
  }, [targetId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!parsed) {
    return (
      <div className="my-auto text-center">
        <p className="text-[0.75rem] font-extrabold">Badge not found</p>
        <p className="mt-1.5 text-[0.5938rem] text-slate-300">This link is incomplete or isn't a badgeIn code.</p>
        <Link to="/" className="mt-3 inline-block text-[0.625rem] font-bold text-brand">Go home</Link>
      </div>
    );
  }

  const p = parsed.shared;
  const employer = isEmployerBadge(p);
  const saved = has(p.id);

  const connectedNow = justConnected.id === p.id;
  // Scanned (not opened from My connections) someone who was already saved.
  const alreadySaved = !!account && !own && !fromList && saved && !connectedNow;

  return (
    <div className="flex flex-1 flex-col">
      {account && (
        <div className="flex items-center justify-between gap-2">
          <Link
            to={account.role === "employer" ? "/employer" : "/badge"}
            className="rounded-full border border-line px-3 py-1.5 text-[0.5938rem] font-bold text-white transition hover:bg-chip"
          >
            {account.role === "employer" ? "‹ Back to dashboard" : "‹ Back to my badge"}
          </Link>
          {account.role === "attendee" && (
            <Link to="/connections" className="text-[0.5938rem] font-bold text-brand">My connections ›</Link>
          )}
        </div>
      )}

      {(connectedNow || alreadySaved) && (
        <div
          role="status"
          className="mt-2.5 rounded-xl border border-green-500/40 bg-green-500/15 px-3 py-2.5 text-center motion-safe:animate-[pulse_1s_ease-in-out_1]"
        >
          <p className="text-[0.8125rem] font-extrabold text-green-400">
            ✓ {connectedNow ? `Connected with ${p.name}` : `Already connected with ${p.name}`}
          </p>
          <p className="mt-0.5 text-[0.5625rem] leading-snug text-slate-200">
            {account?.role === "employer" ? "Saved to your dashboard." : "Saved to My connections."}
            {sharedWith === p.id && " They get your badge too."}
          </p>
          {account?.role === "attendee" && (
            <Link
              to="/scan"
              className="mt-2 inline-block rounded-lg bg-brand px-4 py-1.5 text-[0.625rem] font-bold text-white transition hover:brightness-110"
            >
              Scan another badge
            </Link>
          )}
        </div>
      )}

      <div className="mt-3">
        {employer && <p className="mb-1 inline-block rounded-full bg-brand/20 px-2 py-0.5 text-[0.5rem] font-bold text-brand">Recruiter</p>}
        <h2 className="text-[0.875rem] font-extrabold leading-tight">{p.name}</h2>
        {employer ? (
          <p className="mt-0.5 text-[0.5938rem] text-slate-300">{[p.program, p.org].filter(Boolean).join(" · ")}</p>
        ) : (
          p.program && <p className="mt-0.5 text-[0.5938rem] text-slate-300">{p.program}</p>
        )}
      </div>

      {employer ? (
        p.skills.length > 0 && (
          <Section title="Hiring for">
            <Chips items={p.skills} />
          </Section>
        )
      ) : (
        <>
          <Section title="Skills">
            {p.skills.length ? <Chips items={p.skills} /> : <Empty />}
          </Section>
          <Section title="Certifications">
            {p.certs.length ? <Chips items={p.certs} /> : <Empty />}
          </Section>

          {/* The badge carries only the file name. Recruiters open the PDF from their dashboard, if it's shared with them. */}
          <Section title="Resume">
            {p.resume ? <p className="truncate text-[0.5938rem] text-white">📄 {p.resume}</p> : <Empty />}
          </Section>
        </>
      )}

      {p.linkedin && (
        <a
          href={p.linkedin}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 rounded-lg bg-linkedin py-2 text-center text-[0.625rem] font-bold text-white transition hover:brightness-110"
        >
          View LinkedIn
        </a>
      )}

      {employer && saved && account?.role === "attendee" && (
        <div className="mt-2"><ShareResumeButton recruiterId={p.id} name={p.name} resume={resume} /></div>
      )}

      {own ? (
        <p className="mt-auto pt-3 text-center text-[0.5625rem] text-slate-400">This is your badge.</p>
      ) : (
      <div className="mt-auto pt-3">
        {account ? (
          <button
            type="button"
            disabled={saved}
            onClick={() => add(p)}
            className={`w-full rounded-lg py-2.5 text-[0.6875rem] font-bold transition ${
              saved ? "border border-line text-green-400" : "bg-brand text-white hover:brightness-110"
            }`}
          >
            {saved ? "✓ Saved to connections" : "Save connection"}
          </button>
        ) : (
          <>
            {/* No account yet: save them now (kept through sign-up), then make the account. */}
            <button
              type="button"
              onClick={() => {
                add(p);
                addPending({ id: p.id, name: p.name });
                navigate("/welcome");
              }}
              className="w-full rounded-lg bg-brand py-2.5 text-[0.6875rem] font-bold text-white transition hover:brightness-110"
            >
              Save connection
            </button>
            <p className="mt-1.5 text-center text-[0.5312rem] text-slate-400">You'll make a quick account first. Just your name, no password.</p>
          </>
        )}
      </div>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-3">
      <p className="mb-1 text-[0.5rem] uppercase tracking-wide text-slate-400">{title}</p>
      {children}
    </div>
  );
}

const Empty = () => <p className="text-[0.5938rem] text-slate-500">Not shared</p>;

function Chips({ items }: { items: string[] }) {
  return (
    <ul className="flex flex-wrap gap-1">
      {items.map((s) => (
        <li key={s} className="rounded-full bg-chip px-2 py-0.5 text-[0.5312rem] font-medium text-brand">{s}</li>
      ))}
    </ul>
  );
}
