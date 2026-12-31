import { useEffect, useRef, useState, type ReactNode } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Link } from "react-router-dom";
import { useAccount } from "../AccountContext";
import { useStored } from "../lib/deviceStore";
import { EMPLOYER_BADGE_KEY, employerBadgeUrl, loadEmployerBadge, saveEmployerBadge, type EmployerBadge as Badge } from "../lib/employerBadge";
import { registerInbox } from "../lib/badgeInbox";
import { EVENT } from "../lib/event";
import { normalizeLinkedin } from "../lib/badgeLink";

const inputCls = "w-full bg-transparent text-[0.6562rem] text-white outline-none placeholder:text-slate-500";
const SUGGESTIONS = ["Co-op", "Internship", "New grad", "Full-time", "Part-time"];

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block rounded-lg border border-line px-2 py-1.5">
      <span className="block text-[0.5rem] text-slate-400">{label}</span>
      {children}
    </label>
  );
}

/** The employer's own badge. Attendees scan it (or tap it on a sticker) to save the recruiter to My connections. */
export default function EmployerBadge() {
  const { account } = useAccount();
  const [badge, setBadge] = useState<Badge>(loadEmployerBadge);
  const [hiringText, setHiringText] = useState(() => badge.hiring.join(", "));
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);

  useEffect(() => saveEmployerBadge(badge), [badge]);
  // Changed somewhere else (another tab, or the account's copy arriving): show that instead.
  const stored = useStored(EMPLOYER_BADGE_KEY);
  useEffect(() => {
    if (stored === null || stored === JSON.stringify(badge)) return;
    const next = loadEmployerBadge();
    setBadge(next);
    setHiringText(next.hiring.join(", "));
  }, [stored]); // eslint-disable-line react-hooks/exhaustive-deps
  // Claim this badge's inbox, so attendees who scan it show up on the dashboard.
  useEffect(() => {
    void registerInbox(badge.id, badge.secret);
  }, [badge.id, badge.secret]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  if (!account) return null;

  const url = employerBadgeUrl(account, badge);
  const setHiring = (text: string) => {
    setHiringText(text);
    const list = text.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 8).map((s) => s.slice(0, 40));
    setBadge((b) => ({ ...b, hiring: [...new Set(list)] }));
  };
  const toggle = (tag: string) => {
    const has = badge.hiring.some((h) => h.toLowerCase() === tag.toLowerCase());
    setHiring((has ? badge.hiring.filter((h) => h.toLowerCase() !== tag.toLowerCase()) : [...badge.hiring, tag]).join(", "));
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      return;
    }
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex flex-1 flex-col">
      <Link to="/employer" className="self-start text-[0.5938rem] text-slate-300 hover:text-white">‹ Dashboard</Link>
      <h2 className="mt-2.5 text-[0.875rem] font-extrabold">My recruiter badge</h2>
      <p className="mt-1 text-[0.5625rem] leading-snug text-slate-300">
        Attendees scan this to save you to their connections, and they show up on your dashboard marked "Scanned you". Show it on your phone, or put it on a sticker for the table.
      </p>

      <div className="mt-3 flex flex-col items-center rounded-xl bg-gradient-to-b from-brand-deep to-[#0a2f8a] px-3 pb-3 pt-3">
        <span className="h-1 w-9 rounded-full bg-white/80" />
        <p className="mt-3 text-[0.7812rem] font-extrabold leading-tight">{account.name}</p>
        <p className="mt-0.5 text-center text-[0.5312rem] text-blue-100">{[badge.title.trim(), account.org].filter(Boolean).join(" · ")}</p>
        <div className="mt-2.5 rounded-lg bg-white p-2">
          <QRCodeSVG
            value={url}
            size={140}
            style={{ width: "8.75rem", height: "8.75rem" }}
            level="M"
            fgColor="#0a3aa8"
            bgColor="#ffffff"
            marginSize={0}
            role="img"
            aria-label="Recruiter badge QR code"
          />
        </div>
        <button
          type="button"
          onClick={copy}
          className="mt-2 w-full rounded-md bg-white py-1.5 text-[0.5938rem] font-bold text-brand-deep hover:brightness-110"
        >
          {copied ? "Copied" : "Copy badge link"}
        </button>
      </div>

      <div className="mt-3 space-y-2">
        <Field label="Job title (optional)">
          <input
            className={inputCls}
            value={badge.title}
            maxLength={80}
            placeholder="Talent Acquisition Partner"
            onChange={(e) => setBadge((b) => ({ ...b, title: e.target.value }))}
          />
        </Field>
        <Field label="LinkedIn (optional)">
          <input
            className={inputCls}
            value={badge.linkedin}
            maxLength={200}
            inputMode="url"
            placeholder="linkedin.com/in/your-name"
            aria-invalid={!!badge.linkedin.trim() && !normalizeLinkedin(badge.linkedin)}
            onChange={(e) => setBadge((b) => ({ ...b, linkedin: e.target.value }))}
          />
          {!!badge.linkedin.trim() && !normalizeLinkedin(badge.linkedin) && (
            <p role="alert" className="mt-1 text-[0.5312rem] leading-snug text-red-400">
              That doesn't look like a LinkedIn profile link (linkedin.com/in/your-name), so it's left off your badge.
            </p>
          )}
        </Field>
        <Field label="Hiring for (comma separated, optional)">
          <input
            className={inputCls}
            value={hiringText}
            maxLength={300}
            placeholder={[...EVENT.programGroups.slice(0, 2).map((g) => g.label), "Co-op"].join(", ")}
            onChange={(e) => setHiring(e.target.value)}
          />
        </Field>
        <div className="flex flex-wrap gap-1">
          {SUGGESTIONS.map((tag) => {
            const on = badge.hiring.some((h) => h.toLowerCase() === tag.toLowerCase());
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(tag)}
                className={`rounded-full px-2 py-0.5 text-[0.5312rem] font-medium transition ${on ? "bg-brand text-white" : "bg-chip text-brand hover:bg-line"}`}
              >
                {on ? "✓ " : "+ "}
                {tag}
              </button>
            );
          })}
        </div>
        <p className="text-[0.5rem] text-slate-500">Changes update the QR straight away. A sticker keeps what it had when it was written.</p>
      </div>
    </div>
  );
}
