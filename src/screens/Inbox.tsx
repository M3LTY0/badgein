import { Link } from "react-router-dom";
import Logo from "../components/Logo";
import { continueWithLinkedIn } from "../lib/linkedin";

// TODO(logic): these chips are display-only. Decide whether they should link anywhere.
const chips = ["Register", "Scan", "Connect"];

export default function Inbox() {
  return (
    <div className="my-auto flex w-full flex-col items-center text-center">
      <Logo size={26} scalable className="mb-5" />

      <h1 className="text-[1.0625rem] font-extrabold leading-tight text-white">
        Scan in.
        <br />
        <span className="text-brand">Badge in.</span>
      </h1>

      <p className="mt-3 max-w-[11.875rem] text-[0.5938rem] leading-snug text-slate-300">
        No paper resumes. One scan, every connection.
      </p>

      <div className="mt-3 flex gap-1.5">
        {chips.map((c) => (
          <span key={c} className="rounded-md border border-line bg-chip px-2.5 py-2 text-[0.5312rem] font-semibold text-brand">
            {c}
          </span>
        ))}
      </div>

      <button
        type="button"
        onClick={() => continueWithLinkedIn()}
        className="mt-3.5 w-full rounded-md bg-linkedin py-2.5 text-[0.6562rem] font-bold text-white transition hover:brightness-110"
      >
        Continue with LinkedIn
      </button>
      <Link
        to="/welcome"
        className="mt-2 w-full rounded-md border border-line bg-page/40 py-2.5 text-[0.6562rem] font-bold text-white transition hover:bg-chip"
      >
        Sign up manually
      </Link>
      <Link to="/privacy" className="mt-3 text-[0.5312rem] text-slate-400 hover:text-white">Privacy</Link>
    </div>
  );
}