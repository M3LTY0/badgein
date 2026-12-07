import { useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Link } from "react-router-dom";
import Avatar from "../components/Avatar";
import EmergexButton from "../components/EmergexButton";
import StickerWriter from "../components/StickerWriter";
import { nfcSupported } from "../lib/nfc";
import { useProfile } from "../ProfileContext";
import { badgeUrl } from "../lib/badgeLink";

/** A QR code can hold about 2,300 characters at this error-correction level; past that it can't be drawn at all. */
const MAX_QR_LENGTH = 2300;

export default function Badge() {
  const { profile } = useProfile();
  const url = badgeUrl(profile);
  const linkRef = useRef<HTMLInputElement>(null);
  const copiedTimer = useRef<number>(0);
  const [copied, setCopied] = useState(false);
  const [writing, setWriting] = useState(false);
  // TODO(logic): the event name ("Career Fair 2026") is hardcoded below; take it from the event the user checked in to.
  const programShort = profile.program.split(",")[0].trim();
  const { share } = profile;
  const shared = ["Skills", share.certs && "Certifications", share.resume && profile.resume && "Resume", share.linkedin && profile.linkedin && "LinkedIn"]
    .filter(Boolean)
    .join(" · ");

  useEffect(() => () => window.clearTimeout(copiedTimer.current), []);

  const copyLink = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(url);
      ok = true;
    } catch {
      const input = linkRef.current;
      if (input) {
        input.focus();
        input.select();
        ok = document.execCommand("copy");
      }
    }
    if (!ok) return;
    setCopied(true);
    window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex flex-1 flex-col">
      <Link to="/profile" className="self-start text-[0.5938rem] text-slate-300 hover:text-white">‹ Edit profile</Link>
      <h2 className="mt-2.5 text-[0.875rem] font-extrabold">My badge</h2>

      <div className="mt-3 flex flex-col items-center rounded-xl bg-gradient-to-b from-brand-deep to-[#0a2f8a] px-3 pb-3 pt-3">
        <span className="h-1 w-9 rounded-full bg-white/80" />
        {profile.photo && <Avatar name={profile.name} photo={profile.photo} size={2.75} className="mt-3" />}
        <p className={`${profile.photo ? "mt-1.5" : "mt-3.5"} text-[0.7812rem] font-extrabold leading-tight`}>{profile.name}</p>
        <p className="mt-0.5 text-[0.5312rem] text-blue-100">{[programShort, "Career Fair 2026"].filter(Boolean).join(" · ")}</p>
        {/* Encodes a link to this attendee's profile, honouring the sharing toggles on the profile screen. */}
        <div className="mt-2 rounded-lg bg-white p-1.5">
          {url.length > MAX_QR_LENGTH ? (
            <p role="alert" className="flex h-[8.75rem] w-[8.75rem] items-center justify-center p-2 text-center text-[0.5625rem] font-medium leading-snug text-[#0a3aa8]">
              Too much on this badge to fit in a QR code. Remove a few skills or certifications on your profile.
            </p>
          ) : (
            /* size is 140px at the normal root font size; the style makes it grow with the phone screen. */
            <QRCodeSVG
              value={url}
              size={140}
              style={{ width: "8.75rem", height: "8.75rem" }}
              level="M"
              fgColor="#0a3aa8"
              bgColor="#ffffff"
              marginSize={0}
              role="img"
              aria-label="Badge QR code"
            />
          )}
        </div>
        <label className="mt-2 w-full">
          <span className="sr-only">Badge link</span>
          <input
            ref={linkRef}
            readOnly
            value={url}
            onFocus={(e) => e.target.select()}
            className="w-full truncate rounded-md border border-white/20 bg-black/20 px-1.5 py-1 text-[0.4688rem] text-blue-50 outline-none"
          />
        </label>
        <button
          type="button"
          onClick={copyLink}
          className="mt-1.5 w-full rounded-md bg-white py-1.5 text-[0.5938rem] font-bold text-brand-deep hover:brightness-110"
        >
          {copied ? "Copied" : "Copy badge link"}
        </button>
        <p className="mt-1.5 text-center text-[0.4688rem] leading-snug text-blue-100">
          Share this link, or paste it on Scan in place of a QR scan
        </p>
        <p className="mt-2 text-center text-[0.4688rem] text-blue-200/80">Shares: {shared}</p>
      </div>

      <div className="mt-2.5 empty:hidden"><EmergexButton /></div>

      {/* Android (Chrome) only: write this badge to an NFC sticker. iPhone users get theirs written at the booth. */}
      {nfcSupported() && (
        <div className="mt-2.5">
          {writing ? (
            <StickerWriter url={url} name="" />
          ) : (
            <button
              type="button"
              onClick={() => setWriting(true)}
              className="w-full rounded-lg border border-line py-2.5 text-[0.6875rem] font-bold text-white transition hover:bg-chip"
            >
              Write my badge to an NFC sticker
            </button>
          )}
        </div>
      )}

      {/* TODO(logic): Add to wallet (Apple/Google Wallet pass). */}
      <button type="button" className="mt-2.5 w-full rounded-lg border border-line py-2.5 text-[0.6875rem] font-bold text-white transition hover:bg-chip">
        Add to wallet
      </button>
      <Link to="/scan" className="mt-2 block w-full rounded-lg bg-brand py-2.5 text-center text-[0.6875rem] font-bold text-white transition hover:brightness-110">
        Scan a badge
      </Link>
    </div>
  );
}
