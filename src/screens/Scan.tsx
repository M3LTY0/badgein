import { Link, useNavigate } from "react-router-dom";
import Scanner from "../components/Scanner";

/**
 * Scan another attendee's (or a recruiter's) badge with the camera. A good scan opens their profile, which saves the
 * connection and says so (see PublicProfile).
 */
export default function Scan() {
  const navigate = useNavigate();

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex items-center justify-between">
        <Link to="/badge" className="rounded-full border border-line px-3 py-1.5 text-[0.5938rem] font-bold text-white transition hover:bg-chip">‹ Back to my badge</Link>
        <Link to="/connections" className="text-[0.5938rem] font-bold text-brand">My connections ›</Link>
      </div>
      <h2 className="mt-2.5 text-[0.875rem] font-extrabold">Scan a badge</h2>
      <p className="mb-3 mt-1 text-[0.5625rem] text-slate-300">Scan someone's badge QR to connect. They get your badge too.</p>
      <Scanner autoStart onProfile={(_shared, encoded) => navigate(`/p#d=${encoded}`, { replace: true })} />
    </div>
  );
}
