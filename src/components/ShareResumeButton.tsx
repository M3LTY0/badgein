import { useState } from "react";
import { isSharedWith, shareResume, type MyResume } from "../lib/resumes";

/** A student's switch for one recruiter: let them open my resume PDF, or take that back. */
export default function ShareResumeButton({ recruiterId, name, resume }: { recruiterId: string; name: string; resume: MyResume }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (resume.state !== "saved") return null;
  const on = isSharedWith(resume, recruiterId);
  const change = async () => {
    setBusy(true);
    setError("");
    try {
      await shareResume(recruiterId, !on);
      resume.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't change sharing.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-1.5">
      {on && <p className="mb-1 text-[0.5312rem] text-green-400">✓ {name} can open your resume</p>}
      <button
        type="button"
        disabled={busy}
        onClick={() => void change()}
        className={`w-full rounded-lg py-1.5 text-[0.5625rem] font-bold transition disabled:opacity-60 ${
          on ? "border border-line text-slate-200 hover:bg-chip" : "border border-brand text-brand hover:bg-brand/10"
        }`}
      >
        {on ? "Stop sharing resume" : `Share my resume with ${name}`}
      </button>
      {error && <p role="alert" className="mt-1 text-[0.5312rem] text-red-400">{error}</p>}
    </div>
  );
}
