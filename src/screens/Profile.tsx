import { useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import Avatar from "../components/Avatar";
import SaveStatus from "../components/SaveStatus";
import { CERTIFICATIONS, SKILLS } from "../lib/options";
import { parseResume, ResumeError, type ParsedResume } from "../lib/resumeParser";
import { normalizeLinkedin } from "../lib/badgeLink";
import { continueWithLinkedIn } from "../lib/linkedin";
import { removeResume, saveResume, setAutoShare, useMyResume } from "../lib/resumes";
import { useAccountSync } from "../AccountSync";
import { useProfile } from "../ProfileContext";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="block rounded-lg border border-line px-2 py-1.5">
      <span className="block text-[0.5rem] text-slate-400">{label}</span>
      {children}
    </div>
  );
}

const inputCls = "w-full bg-transparent text-[0.6562rem] text-white outline-none placeholder:text-slate-500";

/** Keeps the badge QR code small enough to scan: the QR holds everything listed here. */
const MAX_CUSTOM_LENGTH = 40;
const MAX_ITEMS = 20;

function MultiSelect({ values, onChange, placeholder, options, addLabel }: {
  values: string[]; onChange: (v: string[]) => void; placeholder: string; options: string[]; addLabel: string;
}) {
  const [draft, setDraft] = useState("");
  const full = values.length >= MAX_ITEMS;
  const remaining = options.filter((o) => !values.includes(o));

  /** Add what was typed. Matching a listed option (any capitalisation) uses the listed spelling; repeats are ignored. */
  const addDraft = () => {
    const typed = draft.trim().replace(/\s+/g, " ").slice(0, MAX_CUSTOM_LENGTH);
    if (!typed) return;
    const value = options.find((o) => o.toLowerCase() === typed.toLowerCase()) ?? typed;
    if (!full && !values.some((v) => v.toLowerCase() === value.toLowerCase())) onChange([...values, value]);
    setDraft("");
  };

  return (
    <>
      <span className="relative block">
        <select
          value=""
          onChange={(e) => e.target.value && !full && onChange([...values, e.target.value])}
          className={`${inputCls} cursor-pointer appearance-none py-0.5 pl-1 pr-5 [&>option]:text-black`}
        >
          <option value="">{placeholder}</option>
          {remaining.map((o) => <option key={o}>{o}</option>)}
        </select>
        <svg className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 text-white" width="8" height="8" viewBox="0 0 10 10" fill="none" aria-hidden>
          <path d="M2 3.5 5 6.5 8 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span className="mt-1 flex items-center gap-1 border-t border-line pt-1">
        <input
          aria-label={`Add your own ${addLabel}`}
          className={inputCls}
          value={draft}
          maxLength={MAX_CUSTOM_LENGTH}
          placeholder={`Or add your own ${addLabel}`}
          onChange={(e) => setDraft(e.target.value)}
          // Enter adds the entry. It must not submit the profile form.
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addDraft();
            }
          }}
        />
        <button
          type="button"
          onClick={addDraft}
          className="flex-none rounded bg-chip px-1.5 py-0.5 text-[0.5312rem] font-semibold text-brand hover:bg-line"
        >
          Add
        </button>
      </span>
      {full && <p className="mt-1 text-[0.5rem] text-slate-400">That's the limit of {MAX_ITEMS}. Remove one to add another.</p>}
      {values.length > 0 && (
        <ul className="mt-1.5 flex flex-wrap gap-1">
          {values.map((v) => (
            <li key={v} className="flex items-center gap-1 rounded-full bg-chip py-0.5 pl-2 pr-1 text-[0.5312rem] font-medium text-brand">
              {v}
              <button
                type="button"
                aria-label={`Remove ${v}`}
                onClick={() => onChange(values.filter((x) => x !== v))}
                className="flex h-3 w-3 items-center justify-center rounded-full text-[0.625rem] leading-none hover:bg-line"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function Profile() {
  const navigate = useNavigate();
  // Just signed up from "Save connection" on someone's badge (screens/Welcome.tsx).
  const savedName = (useLocation().state as { savedName?: string } | null)?.savedName ?? "";
  const { profile, update } = useProfile();
  const { name, program, skills, certs, resume, linkedin, share, photo } = profile;
  // A link that isn't a real-looking LinkedIn profile (a placeholder, another site) would lead nowhere on the badge.
  const linkedinBad = !!linkedin.trim() && !normalizeLinkedin(linkedin);
  const setShare = (patch: Partial<typeof share>) => update({ share: { ...share, ...patch } });
  const setName = (v: string) => update({ name: v });
  const setProgram = (v: string) => update({ program: v });
  const setSkills = (v: string[]) => update({ skills: v });
  const setCerts = (v: string[]) => update({ certs: v });
  const [reading, setReading] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  // The PDF itself: kept only if the student asks for that, separately from reading it to fill in the form.
  const stored = useMyResume();
  const { finish } = useAccountSync();
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [fileNote, setFileNote] = useState("");
  const changeStored = async (work: () => Promise<void>, keepFile = false) => {
    setSaving(true);
    setFileNote("");
    try {
      await work();
      if (!keepFile) setFile(null);
      stored.reload();
    } catch (err) {
      setFileNote(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setSaving(false);
    }
  };

  /** Merge what the parser found into the profile. Skills/certs are added to, never removed from. */
  const applyParsed = (p: ParsedResume, fileName: string, source: "ai" | "local") => {
    // Only as many as fit under the cap, so the "added N skills" message stays true.
    const newSkills = p.skills.filter((s) => !skills.includes(s)).slice(0, Math.max(0, MAX_ITEMS - skills.length));
    const newCerts = p.certs.filter((c) => !certs.includes(c)).slice(0, Math.max(0, MAX_ITEMS - certs.length));
    update({
      resume: fileName,
      ...(p.name && { name: p.name }),
      ...(p.program && { program: p.program }),
      ...(p.linkedin && { linkedin: p.linkedin }),
      skills: [...skills, ...newSkills],
      certs: [...certs, ...newCerts],
    });
    const filled = [p.name && "name", p.program && "program", p.linkedin && "LinkedIn"].filter(Boolean) as string[];
    const added = [newSkills.length && plural(newSkills.length, "skill"), newCerts.length && plural(newCerts.length, "certification")].filter(Boolean);
    const found = [...(filled.length ? [`filled in ${filled.join(", ")}`] : []), ...(added.length ? [`added ${added.join(" and ")}`] : [])];
    setNotice({
      kind: "ok",
      text: found.length
        ? `Read your resume (${source === "ai" ? "with AI" : "keyword match"}): ${found.join("; ")}. Check it looks right.`
        : "Read your resume, but nothing could be filled in automatically. Add your details below.",
    });
  };

  const onResumeChosen = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    setNotice(null);
    try {
      const { data, source } = await parseResume(file);
      applyParsed(data, file.name, source);
      setFile(file);
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof ResumeError ? err.message : "Something went wrong reading that file." });
    } finally {
      setReading(false);
    }
  };

  return (
    <form
      className="flex flex-1 flex-col"
      // TODO(logic): validate fields and save the profile to a backend, and generate the badge ID, before navigating.
      onSubmit={(e) => {
        e.preventDefault();
        if (linkedinBad) {
          document.querySelector<HTMLInputElement>('input[aria-label="LinkedIn profile"]')?.focus();
          return;
        }
        navigate("/badge");
      }}
    >
      <Link to="/" className="self-start text-[0.5938rem] text-slate-300 hover:text-white">‹ Back</Link>
      {savedName && (
        <div role="status" className="mt-2.5 rounded-xl border border-green-500/40 bg-green-500/15 px-3 py-2 text-center">
          <p className="text-[0.75rem] font-extrabold text-green-400">✓ Saved {savedName}</p>
          <p className="mt-0.5 text-[0.5625rem] leading-snug text-slate-200">They're in My connections. Now finish your profile to get your own badge.</p>
        </div>
      )}
      <div className="mt-2.5 flex items-center gap-2">
        {photo && <Avatar name={name} photo={photo} size={1.75} />}
        <h2 className="text-[0.875rem] font-extrabold">Your profile</h2>
      </div>
      <SaveStatus what="your profile" className="mt-2" />

      <div className="mb-3 mt-3 flex flex-col gap-2.5">
        {/* Upload comes first: a good resume fills in most of the fields below. */}
        <label className={`flex items-center justify-center gap-1 rounded-lg border-2 border-dashed border-brand px-2 py-2.5 text-[0.5625rem] text-white ${reading ? "cursor-wait opacity-70" : "cursor-pointer"}`}>
          <input
            type="file"
            accept=".pdf,application/pdf"
            className="sr-only"
            disabled={reading}
            aria-label="Upload resume (PDF)"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = ""; // allow picking the same file again
              void onResumeChosen(file);
            }}
          />
          {reading ? (
            <span className="text-brand">Reading your resume…</span>
          ) : resume ? (
            <>
              <span className="truncate">{resume}</span>
              <span className="whitespace-nowrap text-brand">✓ Read · replace</span>
            </>
          ) : (
            <span className="text-brand">Upload resume (PDF) to auto-fill</span>
          )}
        </label>
        {!notice && (
          <p className="-mt-1 text-[0.5rem] leading-snug text-slate-400">
            The resume's text is sent to an AI service (Anthropic) to fill in your details. The file itself isn't
            uploaded unless you save it below.{" "}
            <Link to="/privacy" className="font-bold text-brand">Privacy</Link>
          </p>
        )}
        {notice && (
          <p role="status" className={`-mt-1 text-[0.5312rem] leading-snug ${notice.kind === "error" ? "text-red-400" : "text-slate-300"}`}>
            {notice.text}
          </p>
        )}

        {(file || stored.state === "saved" || (stored.state === "none" && resume)) && (
          <Field label="Resume PDF for recruiters">
            {stored.state === "saved" && (
              <p className="mt-0.5 text-[0.5312rem] leading-snug text-slate-300">
                {share.resume
                  ? "✓ Your PDF is saved privately. Who can open it?"
                  : "Your PDF is saved privately. Nobody else can open it while Resume is turned off below."}
              </p>
            )}
            {stored.state === "saved" && share.resume && (
              <div className="mt-1 flex flex-col gap-1" role="radiogroup" aria-label="Who can open my resume">
                {([
                  [false, "Only recruiters I pick", "Tap Share next to them in My connections."],
                  [true, "Any recruiter I connect with", "They can open it once they're in My connections. We don't check who is really a recruiter."],
                ] as const).map(([auto, label, hint]) => (
                  <label key={label} className="flex cursor-pointer items-start gap-1.5 text-[0.5938rem] text-white">
                    <input
                      type="radio"
                      name="resume-access"
                      checked={stored.auto === auto}
                      disabled={saving}
                      onChange={() => void changeStored(() => setAutoShare(auto), true)}
                      className="mt-0.5 h-3 w-3 flex-none accent-brand"
                    />
                    <span>
                      {label}
                      <span className="block text-[0.5rem] leading-snug text-slate-400">{hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            )}
            {stored.state === "none" && (
              <p className="mt-0.5 text-[0.5312rem] leading-snug text-slate-300">
                Save the PDF privately, then choose which recruiters can open it. It includes everything on your resume, such as
                your phone number or address.
                {!file && " Choose your resume again above to save it."}
              </p>
            )}
            {stored.state === "signed-out" && (
              <p className="mt-0.5 text-[0.5312rem] leading-snug text-slate-300">
                To let recruiters open your PDF,{" "}
                <button type="button" onClick={() => void continueWithLinkedIn("/profile")} className="font-bold text-brand">sign in with LinkedIn</button>.
              </p>
            )}
            {stored.state === "error" && (
              <p className="mt-0.5 text-[0.5312rem] leading-snug text-slate-300">Couldn't check your saved PDF. Your badge still works.</p>
            )}
            <div className="mt-1 flex gap-1.5">
              {file && (stored.state === "none" || stored.state === "saved") && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void changeStored(async () => {
                    // The account has to exist before it can hold a file.
                    if (!(await finish())) throw new Error("Couldn't save your profile yet. Check your connection, then try again.");
                    await saveResume(file);
                  })}
                  className="rounded bg-brand px-2 py-1 text-[0.5312rem] font-bold text-white disabled:opacity-60"
                >
                  {saving ? "Working…" : stored.state === "saved" ? "Replace with the new PDF" : "Save my PDF"}
                </button>
              )}
              {stored.state === "saved" && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void changeStored(removeResume)}
                  className="rounded border border-line px-2 py-1 text-[0.5312rem] font-bold text-slate-200 disabled:opacity-60"
                >
                  Delete PDF
                </button>
              )}
            </div>
            {fileNote && <p role="alert" className="mt-1 text-[0.5312rem] text-red-400">{fileNote}</p>}
          </Field>
        )}

        <Field label="Name">
          <input aria-label="Name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Program">
          <input aria-label="Program" className={inputCls} value={program} onChange={(e) => setProgram(e.target.value)} />
        </Field>
        <Field label="Skills">
          <MultiSelect values={skills} onChange={setSkills} placeholder="Select a skill…" options={SKILLS} addLabel="skill" />
        </Field>
        <Field label="Certifications">
          <MultiSelect values={certs} onChange={setCerts} placeholder="Select a certification…" options={CERTIFICATIONS} addLabel="certification" />
        </Field>

        <Field label="LinkedIn profile">
          <input
            aria-label="LinkedIn profile"
            className={inputCls}
            value={linkedin}
            placeholder="linkedin.com/in/your-name"
            aria-invalid={linkedinBad}
            onChange={(e) => update({ linkedin: e.target.value })}
          />
          {linkedinBad && (
            <p role="alert" className="mt-1 text-[0.5312rem] leading-snug text-red-400">
              That doesn't look like a LinkedIn profile link. Copy it from your LinkedIn profile (it looks like
              linkedin.com/in/your-name), or leave this empty.
            </p>
          )}
        </Field>

        <Field label="Anyone who scans your badge can see">
          <p className="mt-0.5 text-[0.5938rem] text-slate-300">Name, program and skills</p>
          <div className="mt-1.5 flex flex-col gap-1">
            {([
              ["resume", "Resume"],
              ["certs", "Certifications"],
              ["linkedin", "LinkedIn"],
            ] as const).map(([key, label]) => (
              <label key={key} className="flex cursor-pointer items-center gap-1.5 text-[0.5938rem] text-white">
                <input
                  type="checkbox"
                  checked={share[key]}
                  onChange={(e) => setShare({ [key]: e.target.checked })}
                  className="h-3 w-3 accent-brand"
                />
                {label}
              </label>
            ))}
          </div>
        </Field>

      </div>

      <button
        type="submit"
        className="mt-auto w-full rounded-lg bg-brand py-2.5 text-[0.6875rem] font-bold text-white transition hover:brightness-110"
      >
        Get my badge
      </button>
    </form>
  );
}
