import { useRef } from "react";
import { NavLink } from "react-router-dom";
import { useAccount } from "../AccountContext";
import { useAccountSync } from "../AccountSync";
import { useProfile } from "../ProfileContext";
import Logo from "./Logo";

// Sizes here are in px on purpose: the phone screens scale up on real phones (see index.css), the header does not.
export default function Header() {
  const { account, signOut } = useAccount();
  const { profile } = useProfile();
  const { status, finish } = useAccountSync();

  /** What clearing this device would mean for the person signed in on it. */
  const consequence = async () => {
    if (!status) return "This deletes your account and everything saved on this device, including saved connections. It can't be undone. Badges you've already shared aren't deleted.";
    return (await finish())
      ? "Everything is saved to your LinkedIn account and comes back when you sign in again. This device will be cleared."
      : "Your latest changes haven't been saved to your LinkedIn account yet, so they will be lost. The rest comes back when you sign in again.";
  };
  const confirmSignOut = async () => {
    if (window.confirm(`Sign out? ${await consequence()}`)) await signOut();
  };

  // Hidden booth reset: hold the logo for a second. Clears this device's account, profile and connections, so the next
  // visitor starts fresh.
  const holdTimer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const startHold = () => {
    held.current = false;
    holdTimer.current = window.setTimeout(() => {
      held.current = true;
      void consequence().then((c) => {
        if (window.confirm(`Reset this device for the next person? ${c}`)) void signOut();
      });
    }, 1000);
  };
  const endHold = () => window.clearTimeout(holdTimer.current);

  // Attendees can rename themselves on the profile screen, so show that name.
  const shownName = account?.role === "attendee" ? profile.name || account.name : account?.name;

  return (
    <header className="flex items-center justify-between gap-[8px] px-[12px] py-[10px]">
      <NavLink
        to="/"
        className="flex flex-none select-none items-baseline gap-[8px] whitespace-nowrap [-webkit-touch-callout:none]"
        onPointerDown={startHold}
        onPointerUp={endHold}
        onPointerLeave={endHold}
        onPointerCancel={endHold}
        onContextMenu={(e) => e.preventDefault()}
        // A long press shouldn't also follow the link.
        onClick={(e) => held.current && e.preventDefault()}
      >
        <Logo size={22} />
        <span className="text-[10px] text-blue-300/70">prototype</span>
      </NavLink>
      {account && (
        <div className="flex min-w-0 items-center gap-[8px]">
          <span className="min-w-0 truncate text-[12px] font-medium text-white/90">{shownName}</span>
          <span className="flex-none rounded-[4px] bg-chip px-[6px] py-[2px] text-[10px] font-semibold text-brand">
            {account.role === "employer" ? "Employer" : "Attendee"}
          </span>
          <button
            type="button"
            onClick={confirmSignOut}
            className="flex-none rounded-[6px] border border-line px-[10px] py-[5px] text-[12px] font-medium text-white/90 transition-colors hover:bg-chip"
          >
            Sign out
          </button>
        </div>
      )}
    </header>
  );
}
