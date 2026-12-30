import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Avatar from "../components/Avatar";
import ShareResumeButton from "../components/ShareResumeButton";
import SaveStatus from "../components/SaveStatus";
import { useConnections } from "../ConnectionsContext";
import { encodeShared, isEmployerBadge } from "../lib/badgeLink";
import { isSharedWith, shareResume, useMyResume } from "../lib/resumes";

/** When someone was saved, in words ("just now", "5 min ago", "Yesterday", "Dec 9"). */
function savedAgo(t: number, now: number): string {
  const min = Math.floor((now - t) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs} h ago`;
  if (hrs < 48) return "Yesterday";
  return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** An attendee's own list of the people they've met: everyone whose badge they scanned or sticker they tapped. */
export default function Connections() {
  const { connections, remove } = useConnections();
  const resume = useMyResume();
  const [query, setQuery] = useState("");
  const [confirming, setConfirming] = useState("");
  const [removeError, setRemoveError] = useState("");
  const now = Date.now();
  // Removing a recruiter also closes the resume to them, and that has to hold if they connect again.
  const removeOne = async (id: string, recruiter: boolean) => {
    setRemoveError("");
    try {
      if (recruiter && resume.state === "saved" && isSharedWith(resume, id)) {
        await shareResume(id, false);
        resume.reload();
      }
      remove(id);
    } catch {
      setRemoveError("Couldn't stop sharing your resume with them, so they weren't removed. Check your connection, then try again.");
    }
  };

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return connections;
    return connections.filter((c) =>
      [c.name, c.program, c.org ?? "", isEmployerBadge(c) ? "recruiter" : "", ...c.skills, ...c.certs].some((v) => v.toLowerCase().includes(q)),
    );
  }, [connections, query]);

  return (
    <div className="flex flex-1 flex-col">
      <Link to="/badge" className="self-start rounded-full border border-line px-3 py-1.5 text-[0.5938rem] font-bold text-white transition hover:bg-chip">‹ Back to my badge</Link>
      <h2 className="mt-2.5 text-[0.875rem] font-extrabold">
        My connections{connections.length > 0 && <span className="text-slate-400"> · {connections.length}</span>}
      </h2>
      <p className="mb-2.5 mt-1 text-[0.5625rem] text-slate-300">Everyone whose badge you've scanned or tapped.</p>
      <SaveStatus what="your connections" className="mb-2.5" />

      {connections.length === 0 ? (
        <div className="my-auto text-center">
          <p className="text-[0.6875rem] font-bold">No connections yet</p>
          <p className="mt-1 text-[0.5625rem] leading-snug text-slate-300">
            Scan someone's badge QR, or tap their badgeIn sticker with your phone, and they'll show up here.
          </p>
          <Link to="/scan" className="mt-3 inline-block rounded-lg bg-brand px-4 py-2 text-[0.625rem] font-bold text-white transition hover:brightness-110">
            Scan a badge
          </Link>
        </div>
      ) : (
        <>
          {connections.length > 3 && (
            <label className="mb-2 block rounded-lg border border-line px-2 py-1.5">
              <span className="sr-only">Search connections</span>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by name, program or skill"
                className="w-full bg-transparent text-[0.625rem] text-white outline-none placeholder:text-slate-500"
              />
            </label>
          )}

          <ul className="space-y-1.5">
            {shown.map((c) => (
              <li key={c.id} className="rounded-lg border border-line p-2">
                <div className="flex items-start gap-2">
                  <Avatar name={c.name} size={2} className="shrink-0" />
                  <Link to={`/p#d=${encodeShared(c)}`} state={{ fromList: true }} className="min-w-0 flex-1">
                    <p className="truncate text-[0.6875rem] font-bold text-white">
                      {c.name}
                      {isEmployerBadge(c) && (
                        <span className="ml-1 rounded-full bg-brand/20 px-1.5 py-px align-middle text-[0.4375rem] font-bold text-brand">Recruiter</span>
                      )}
                      {c.scannedYou && (
                        <span className="ml-1 rounded-full bg-emerald-100 px-1.5 py-px align-middle text-[0.4375rem] font-bold text-emerald-700">Scanned you</span>
                      )}
                    </p>
                    {isEmployerBadge(c) ? (
                      <p className="truncate text-[0.5312rem] text-slate-300">{[c.program, c.org].filter(Boolean).join(" · ")}</p>
                    ) : (
                      c.program && <p className="truncate text-[0.5312rem] text-slate-300">{c.program}</p>
                    )}
                    <p className="mt-0.5 text-[0.4688rem] text-slate-500">Met {savedAgo(c.savedAt, now)}</p>
                  </Link>
                  {c.linkedin && (
                    <a
                      href={c.linkedin}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`${c.name} on LinkedIn`}
                      className="shrink-0 rounded-md bg-linkedin px-2 py-1 text-[0.5rem] font-bold text-white transition hover:brightness-110"
                    >
                      LinkedIn
                    </a>
                  )}
                </div>

                {c.skills.length > 0 && (
                  <ul className="mt-1.5 flex flex-wrap gap-1">
                    {c.skills.slice(0, 4).map((s) => (
                      <li key={s} className="rounded-full bg-chip px-1.5 py-0.5 text-[0.4688rem] font-medium text-brand">{s}</li>
                    ))}
                    {c.skills.length > 4 && <li className="px-1 py-0.5 text-[0.4688rem] text-slate-400">+{c.skills.length - 4} more</li>}
                  </ul>
                )}

                {isEmployerBadge(c) && <ShareResumeButton recruiterId={c.id} name={c.name} resume={resume} />}

                {confirming === c.id && removeError && <p role="alert" className="mt-1.5 text-[0.5312rem] text-red-400">{removeError}</p>}
                <div className="mt-1.5 flex justify-end">
                  {confirming === c.id ? (
                    <span className="text-[0.5rem] text-slate-300">
                      Remove {c.name.split(" ")[0]}?{" "}
                      <button type="button" onClick={() => void removeOne(c.id, isEmployerBadge(c))} className="font-bold text-red-400 underline">Remove</button>{" "}
                      <button type="button" onClick={() => setConfirming("")} className="underline">Keep</button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => setConfirming(c.id)} className="text-[0.5rem] text-slate-500 hover:text-slate-300">
                      Remove
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {shown.length === 0 && <p className="mt-2 text-center text-[0.5625rem] text-slate-400">No one matches "{query}".</p>}
        </>
      )}
    </div>
  );
}
