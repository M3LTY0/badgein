import { useState } from "react";

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

/** Round profile picture, or the person's initials when there is no picture or it fails to load. `size` is in rem. */
export default function Avatar({ name, photo, size = 3, className = "" }: { name: string; photo?: string; size?: number; className?: string }) {
  const [broken, setBroken] = useState<string>("");
  const dim = { width: `${size}rem`, height: `${size}rem` };
  if (photo && broken !== photo) {
    return (
      <img
        src={photo}
        alt=""
        style={dim}
        // LinkedIn's image server doesn't need to know which page shows the picture.
        referrerPolicy="no-referrer"
        onError={() => setBroken(photo)}
        className={`flex-none rounded-full object-cover ring-2 ring-white/80 ${className}`}
      />
    );
  }
  return (
    <span
      aria-hidden
      style={{ ...dim, fontSize: `${size * 0.38}rem` }}
      className={`flex flex-none items-center justify-center rounded-full bg-white/15 font-extrabold text-white ring-2 ring-white/40 ${className}`}
    >
      {initials(name)}
    </span>
  );
}
