import { useEffect, useMemo, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import Scanner from "../components/Scanner";
import { nfcErrorMessage, nfcSupported, scanBadgeStickers } from "../lib/nfc";
import SaveStatus from "../components/SaveStatus";
import { useConnections, type RecruitmentStatus } from "../ConnectionsContext";
import { exportCandidatesCsv } from "../lib/exportCandidates";
import { badgeUrlFor, encodeShared, MAX_QR_LENGTH, parseBadgeLink, programGroup, type SharedProfile } from "../lib/badgeLink";
import { lookupSticker, stickerCodeFrom } from "../lib/stickerBadges";
import { useAccount } from "../AccountContext";
import { Link } from "react-router-dom";
import { isEmployerBadge } from "../lib/badgeLink";
import { myInbox, sendMyBadge } from "../lib/badgeInbox";
import { openResume, resumesSharedWithMe } from "../lib/resumes";

type Status = RecruitmentStatus;
type Candidate = {
  /** The badge ID. */
  key: string;
  name: string; program: string; skills: string; skillList: string[]; certs: string; status: Status;
  resume: string; linkedin: string; notes: string; savedAt: number;
  /** Came in through the recruiter inbox: they scanned this employer's badge. */
  scannedYou: boolean;
};

const FILTERS = ["All", "Software Dev", "Data Analytics", "UX Design"] as const;

/** "just now", "5 min ago", "2 h ago", or the date for anything older than a day. */
function scannedAgo(t: number, now = Date.now()): string {
  const min = Math.floor((now - t) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ago`;
  return new Date(t).toLocaleDateString();
}

const pill = (s: Status) =>
  s === "New"
    ? "bg-[#2f6fe0] text-white"
    : s === "Interested"
    ? "bg-green-500/15 text-green-400"
    : s === "Follow up"
    ? "bg-yellow-400/15 text-yellow-300"
    : "bg-red-500/15 text-red-400";

export default function Employer() {
  const { account } = useAccount();
  const { connections, add, updateRecruitment } = useConnections();
  const [scanning, setScanning] = useState(false);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const [skill, setSkill] = useState("");
  const [selected, setSelected] = useState("");
  // The candidate whose badge QR is showing, so another recruiter can scan them in.
  const [sharing, setSharing] = useState<SharedProfile | null>(null);
  const detailRef = useRef<HTMLElement>(null);
  // Resumes students have shared with this recruiter. Rechecked when someone is selected or the app comes back.
  const [resumes, setResumes] = useState<Map<string, string>>(new Map());
  const [resumeError, setResumeError] = useState("");
  useEffect(() => {
    let stopped = false;
    setResumeError("");
    const check = () => {
      if (!document.hidden) void resumesSharedWithMe().then((m) => m && !stopped && setResumes(m), () => {});
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", check);
    };
  }, [selected]);
  const openCandidateResume = async (path: string) => {
    setResumeError("");
    if (!(await openResume(path).catch(() => false))) setResumeError("Couldn't open it. They may have stopped sharing it.");
  };

  // Attendees and recruiters who scanned this employer's badge arrive through components/InboxSync.tsx.

  // Close the scan and share dialogs with Escape.
  useEffect(() => {
    if (!scanning && !sharing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setScanning(false);
      setSharing(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [scanning, sharing]);

  const all = useMemo<Candidate[]>(() => {
    const scanned: Candidate[] = connections.filter((c) => !isEmployerBadge(c)).map((c) => ({
      key: c.id,
      name: c.name,
      program: programGroup(c.program),
      skills: c.skills.join(", ") || "—",
      skillList: c.skills,
      certs: c.certs.join(", ") || "None listed",
      status: c.status ?? "New",
      notes: c.notes ?? "",
      savedAt: c.savedAt,
      scannedYou: !!c.scannedYou,
      resume: c.resume,
      linkedin: c.linkedin,
    }));
    return scanned;
  }, [connections]);
  // Every skill on someone in the list, most common first, for the skill filter.
  const skillOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of all) for (const s of c.skillList) counts.set(s, (counts.get(s) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([s]) => s);
  }, [all]);
  const rows = all.filter(
    (c) => (filter === "All" || c.program === filter) && (!skill || c.skillList.includes(skill)),
  );
  const current = all.find((c) => c.key === selected) ?? all[0];
  const recruiters = useMemo(() => connections.filter(isEmployerBadge), [connections]);
  const addAndShow = (shared: SharedProfile) => {
    add(shared);
    // Two-way: they get this recruiter's badge too (lib/badgeInbox.ts).
    const me = myInbox(account, undefined, { create: true });
    if (me) void sendMyBadge(shared.id, me);
    setScanning(false);
    if (isEmployerBadge(shared)) return; // shows under "Recruiters you've met"
    setSelected(shared.id);
    setFilter("All");
    setSkill("");
  };
  const set = (s: Status) => current && updateRecruitment(current.key, { status: s });
  // The candidate's own badge, exactly as they shared it: never this recruiter's notes or status.
  const shareCandidate = (id: string) => {
    const c = connections.find((x) => x.id === id);
    if (c) setSharing({ id: c.id, name: c.name, program: c.program, skills: c.skills, certs: c.certs, resume: c.resume, linkedin: c.linkedin });
  };

  const stats = [
    { n: rows.length, label: "Connections" },
    { n: 0, label: "Paper resumes" }, // TODO(logic): hardcoded 0
    { n: rows.filter((c) => c.status === "New").length, label: "New" },
  ];

  return (
    <>
    <main className="employer-scale mx-auto w-full max-w-5xl flex-1 px-3 pb-10 pt-1">
      <SaveStatus px what="your leads" className="mb-2" />
      <section className="rounded-xl border border-line bg-phone p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* TODO(logic): the event name is hardcoded; take it from the event the employer is attending. */}
          <h1 className="text-[15px] font-extrabold">{account?.org || account?.name} · Career Fair 2026</h1>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={all.length === 0}
              onClick={() => exportCandidatesCsv(connections.filter((c) => !isEmployerBadge(c)))}
              className="rounded-full border border-line px-3 py-1 text-[9px] font-bold text-white hover:bg-chip disabled:cursor-not-allowed disabled:opacity-40"
            >
              Export CSV
            </button>
            <Link
              to="/employer/badge"
              title="Your own badge, for attendees to scan"
              className="rounded-full border border-line px-3 py-1 text-[9px] font-bold text-white hover:bg-chip"
            >
              My badge
            </Link>
            <button
              onClick={() => setScanning(true)}
              className="rounded-full bg-brand px-3 py-1 text-[9px] font-bold text-white hover:brightness-110"
            >
              Scan badge
            </button>
            {FILTERS.map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`rounded-full px-2.5 py-1 text-[9px] font-medium ${
                  filter === f ? "bg-brand text-white" : "bg-chip text-brand hover:bg-line"
                }`}
              >
                {f}
              </button>
            ))}
            <span className="relative">
              <select
                aria-label="Filter by skill"
                value={skill}
                onChange={(e) => setSkill(e.target.value)}
                className={`cursor-pointer appearance-none rounded-full py-1 pl-2.5 pr-5 text-[9px] font-medium outline-none [&>option]:text-black ${
                  skill ? "bg-brand text-white" : "bg-chip text-brand hover:bg-line"
                }`}
              >
                <option value="">Any skill</option>
                {skillOptions.map((s) => <option key={s}>{s}</option>)}
              </select>
              <svg className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2" width="7" height="7" viewBox="0 0 10 10" fill="none" aria-hidden>
                <path d="M2 3.5 5 6.5 8 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={skill ? "text-white" : "text-brand"} />
              </svg>
            </span>
          </div>
        </div>

        <div className="mt-2.5 grid grid-cols-3 gap-2">
          {stats.map((s) => (
            <div key={s.label} className="rounded-lg border border-line px-2.5 py-2">
              <p className="text-[15px] font-extrabold leading-tight">{s.n}</p>
              <p className="text-[10px] text-slate-300">{s.label}</p>
            </div>
          ))}
        </div>

        {!current ? (
          <div className="mt-3 rounded-lg border border-dashed border-line px-3 py-8 text-center">
            <p className="text-[12px] font-extrabold">No candidates yet</p>
            <p className="mt-1 text-[10px] text-slate-300">
              Tap Scan badge to scan or paste someone's badge link, or show attendees My badge: anyone who scans it
              shows up here too.
            </p>
          </div>
        ) : (
        <div className="mt-3 grid gap-3 md:grid-cols-[1fr_200px]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-left text-[9px]">
              <thead className="text-slate-400">
                <tr>
                  {["Candidate", "Program", "Skills", "Status"].map((h) => (
                    <th key={h} className="px-2 py-2 font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr><td colSpan={4} className="px-2 py-4 text-center text-slate-400">No one matches these filters yet.</td></tr>
                )}
                {rows.map((c) => (
                  <tr
                    key={c.key}
                    onClick={() => {
                      setSelected(c.key);
                      // Phones: the details sit under the table, so bring them into view.
                      if (window.matchMedia("(max-width: 767px)").matches) detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }}
                    className={`cursor-pointer border-b border-line ${
                      c.key === current?.key ? "bg-[#12306a]" : "hover:bg-chip/60"
                    }`}
                  >
                    <td className="px-2 py-1.5 font-bold">
                      {c.name}
                      {c.scannedYou && (
                        <span className="ml-1 whitespace-nowrap rounded bg-emerald-100 px-1 py-px text-[0.5rem] font-bold text-emerald-700">Scanned you</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5">{c.program}</td>
                    <td className="px-2 py-1.5">{c.skills}</td>
                    <td className="px-2 py-1.5">
                      <span className={`rounded px-1.5 py-0.5 ${pill(c.status)}`}>{c.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <aside ref={detailRef} className="flex scroll-mt-2 flex-col rounded-lg border border-line p-2.5">
            <h2 className="text-[12px] font-extrabold">{current.name}</h2>
            <p className="mt-1.5 text-[9.5px] text-slate-400">{current.program}</p>
            <p className="mt-0.5 text-[9px] text-slate-500">{current.scannedYou ? "Scanned your badge" : "Scanned"} {scannedAgo(current.savedAt)}</p>
            <button
              type="button"
              onClick={() => shareCandidate(current.key)}
              className="mt-2 rounded-lg border border-brand py-2 text-[10px] font-bold text-brand transition hover:bg-brand/10"
            >
              Share via QR code
            </button>
            <p className="mt-3 text-[9.5px] text-slate-400">Certifications</p>
            <p className="mt-1.5 text-[9px] text-slate-300">{current.certs}</p>
            <p className="mt-3 text-[9.5px] text-slate-400">Skills</p>
            <p className="mt-1.5 text-[9px] text-slate-300">{current.skills}</p>
            <p className="mt-3 text-[9.5px] text-slate-400">Resume</p>
            {resumes.has(current.key) ? (
              <button
                type="button"
                onClick={() => void openCandidateResume(resumes.get(current.key)!)}
                className="mt-1.5 rounded-lg bg-brand py-2 text-[10px] font-bold text-white transition hover:brightness-110"
              >
                Open resume (PDF)
              </button>
            ) : (
              <>
                <p className="mt-1.5 truncate text-[9px] text-slate-300">{current.resume ? `📄 ${current.resume}` : "Not shared"}</p>
                {current.resume && (
                  <p className="mt-0.5 text-[9px] leading-snug text-slate-500">
                    To open the PDF, sign in with LinkedIn and ask them to share it with you.
                  </p>
                )}
              </>
            )}
            {resumeError && <p role="alert" className="mt-1 text-[9px] text-red-400">{resumeError}</p>}
            {current.linkedin && (
              <a
                href={current.linkedin}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 rounded-lg bg-linkedin py-2 text-center text-[10px] font-bold text-white transition hover:brightness-110"
              >
                View LinkedIn
              </a>
            )}
            <label htmlFor="employer-candidate-notes" className="mt-3 text-[9.5px] text-slate-400">Private notes (only you can see these)</label>
            <textarea
              id="employer-candidate-notes"
              key={current.key}
              value={current.notes}
              onChange={(e) => updateRecruitment(current.key, { notes: e.target.value })}
              maxLength={3000}
              rows={4}
              placeholder="Notes about this candidate..."
              className="mt-1 w-full resize-y rounded-lg border border-line bg-chip p-2 text-[10px] text-white placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-brand"
            />
            <p className="mt-1 text-[9px] text-slate-400">Status: {current.status}</p>
            <button
              onClick={() => set("New")}
              className="mt-2 rounded-lg border border-line py-2 text-[10px] font-bold transition hover:bg-chip"
            >
              Mark new
            </button>
            <button
              onClick={() => set("Interested")}
              className="mt-2 rounded-lg bg-brand py-2 text-[10px] font-bold transition hover:brightness-110"
            >
              Mark interested
            </button>
            <button
              onClick={() => set("Follow up")}
              className="mt-1.5 rounded-lg border border-line py-2 text-[10px] font-bold transition hover:bg-chip"
            >
              Follow up later
            </button>
            <button
              onClick={() => set("Not interested")}
              className="mt-1.5 rounded-lg border border-red-500/40 py-2 text-[10px] font-bold text-red-400 transition hover:bg-red-500/10"
            >
              Not interested
            </button>
          </aside>
        </div>
        )}
      </section>

      {recruiters.length > 0 && (
        <section className="mt-3 rounded-xl border border-line bg-phone p-3">
          <h2 className="text-[12px] font-extrabold">Recruiters you've met ({recruiters.length})</h2>
          <ul className="mt-2 space-y-1.5">
            {recruiters.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2 rounded-lg border border-line px-2.5 py-2 text-[10px]">
                <div className="min-w-0">
                  <p className="truncate font-bold">
                    {r.name}
                    {r.scannedYou && (
                      <span className="ml-1 whitespace-nowrap rounded bg-emerald-100 px-1 py-px text-[0.5rem] font-bold text-emerald-700">Scanned you</span>
                    )}
                  </p>
                  <p className="truncate text-slate-300">{[r.program, r.org].filter(Boolean).join(" · ") || "Recruiter"}</p>
                </div>
                {r.linkedin && (
                  <a
                    href={r.linkedin}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-none rounded-full border border-line px-2.5 py-1 text-[9px] font-bold hover:bg-chip"
                  >
                    LinkedIn
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>

    {sharing && (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        role="dialog"
        aria-modal="true"
        aria-label={`Share ${sharing.name}`}
        onClick={() => setSharing(null)}
      >
        <div
          className="employer-scale w-[260px] rounded-xl border border-line bg-phone p-3"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="truncate text-[12px] font-extrabold">Share {sharing.name}</h2>
            <button onClick={() => setSharing(null)} aria-label="Close" className="text-[14px] leading-none text-slate-300 hover:text-white">×</button>
          </div>
          <ShareQr shared={sharing} />
        </div>
      </div>
    )}

    {scanning && (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        role="dialog"
        aria-modal="true"
        aria-label="Scan a badge"
        onClick={() => setScanning(false)}
      >
        <div
          className="employer-scale w-[260px] rounded-xl border border-line bg-phone p-3"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-[12px] font-extrabold">Add a badge</h2>
            <button onClick={() => setScanning(false)} aria-label="Close" className="text-[14px] leading-none text-slate-300 hover:text-white">×</button>
          </div>
          <Scanner autoStart onProfile={(shared) => addAndShow(shared)} />
          {nfcSupported() && <TapToAdd onProfile={addAndShow} />}
        </div>
      </div>
    )}
    </>
  );
}

/** A candidate's standard badge QR: another recruiter scans it like the candidate's own badge. */
function ShareQr({ shared }: { shared: SharedProfile }) {
  const url = badgeUrlFor(encodeShared(shared));
  return (
    <>
      <div className="mx-auto w-fit rounded-lg bg-white p-2">
        {url.length > MAX_QR_LENGTH ? (
          <p role="alert" className="flex h-[200px] w-[200px] items-center justify-center p-3 text-center text-[10px] font-medium leading-snug text-[#0a3aa8]">
            Too much on this badge to fit in a QR code.
          </p>
        ) : (
          <QRCodeSVG
            value={url}
            size={200}
            level="M"
            fgColor="#0a3aa8"
            bgColor="#ffffff"
            marginSize={0}
            role="img"
            aria-label={`${shared.name}'s badge QR code`}
          />
        )}
      </div>
      <p className="mt-2 text-center text-[9.5px] leading-snug text-slate-300">
        Another recruiter scans this with Scan badge in badgeIn, or their phone camera, to add {shared.name}. Your notes
        and status aren't included.
      </p>
    </>
  );
}

/** Android (Chrome): add someone by tapping their badge sticker, without the link opening a browser tab. */
function TapToAdd({ onProfile }: { onProfile: (p: SharedProfile) => void }) {
  const [state, setState] = useState<"idle" | "waiting" | string>("idle");
  const abort = useRef<AbortController | null>(null);
  const onProfileRef = useRef(onProfile);
  onProfileRef.current = onProfile;

  useEffect(() => () => abort.current?.abort(), []);

  const start = async () => {
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setState("waiting");
    try {
      await scanBadgeStickers(
        async (url) => {
          // Stickers hold a short link (looked up online). Older ones, and QR-style links, carry the badge itself.
          const code = stickerCodeFrom(url);
          let shared: SharedProfile | null = null;
          if (code) {
            setState("looking");
            const found = await lookupSticker(code);
            if (ctrl.signal.aborted) return;
            if (found === "offline") return setState("Couldn't look up that badge. Check the phone has signal or wifi, then tap again.");
            shared = found === "not-found" ? null : found.shared;
          } else {
            shared = parseBadgeLink(url)?.shared ?? null;
          }
          if (!shared) return setState("That sticker isn't a badgeIn badge.");
          navigator.vibrate?.(60);
          ctrl.abort();
          onProfileRef.current(shared);
        },
        () => setState("Couldn't read that sticker. Hold it still against the back of the phone."),
        ctrl.signal,
      );
    } catch (err) {
      if (!ctrl.signal.aborted) setState(nfcErrorMessage(err));
    }
  };

  return (
    <div className="mt-2 border-t border-line pt-2">
      {state === "waiting" || state === "looking" ? (
        <p role="status" className="animate-pulse text-center text-[10px] font-bold text-brand">
          {state === "looking" ? "Looking up their badge…" : "Hold their badge sticker to the back of this phone…"}
        </p>
      ) : (
        <>
          <button
            type="button"
            onClick={start}
            className="w-full rounded-lg border border-line py-2 text-[10px] font-bold text-white transition hover:bg-chip"
          >
            Or tap their NFC sticker
          </button>
          {state !== "idle" && <p role="alert" className="mt-1 text-[9px] leading-snug text-red-400">{state}</p>}
        </>
      )}
    </div>
  );
}
