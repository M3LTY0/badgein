// NFC stickers via Web NFC. Only Chrome on Android supports it; everywhere else `nfcSupported()` is false and the
// app hides the NFC buttons. iPhones can still READ a sticker: tapping one opens its link in Safari (see PublicProfile).
//
// A sticker holds one thing: the attendee's badge link (the same link as their badge QR code).

// Web NFC isn't in TypeScript's DOM types yet, so these are the parts we use.
type NdefRecordInit = { recordType: "url"; data: string };
type NdefRecord = { recordType: string; data?: DataView };
type NdefReadingEvent = Event & { message: { records: NdefRecord[] } };
interface NdefReader extends EventTarget {
  write(message: { records: NdefRecordInit[] }, options?: { overwrite?: boolean; signal?: AbortSignal }): Promise<void>;
  makeReadOnly(options?: { signal?: AbortSignal }): Promise<void>;
  scan(options?: { signal?: AbortSignal }): Promise<void>;
  onreading: ((e: NdefReadingEvent) => void) | null;
  onreadingerror: ((e: Event) => void) | null;
}
type NdefReaderCtor = new () => NdefReader;

const Reader = (): NdefReaderCtor | undefined =>
  typeof window !== "undefined" ? (window as unknown as { NDEFReader?: NdefReaderCtor }).NDEFReader : undefined;

export const nfcSupported = () => Boolean(Reader()) && window.isSecureContext;

/**
 * Rough capacity for a single link, in characters. The real limit depends on the sticker: NTAG213 ~130,
 * NTAG215 ~490, NTAG216 ~860. Used only to warn before writing; the write itself reports if it doesn't fit.
 */
export const STICKER_CAPACITY = { NTAG213: 130, NTAG215: 490, NTAG216: 860 } as const;

/** Turns Web NFC's errors into something a person at a booth can act on. */
export function nfcErrorMessage(err: unknown): string {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "AbortError") return "Cancelled.";
  if (name === "NotAllowedError") return "NFC permission was refused, or NFC is off. Turn on NFC in the phone's settings and allow it for this site.";
  if (name === "NotSupportedError") return "This phone can't use NFC from the browser.";
  if (name === "NotReadableError") return "Couldn't reach NFC. Make sure it's switched on in the phone's settings.";
  if (name === "InvalidStateError") return "That sticker is locked, so it can't be written again. Use a new one.";
  if (name === "NetworkError")
    return "Lost the sticker, or the badge is too big for it. Hold it still against the back of the phone, or try a bigger sticker (NTAG216).";
  return "Couldn't write that sticker. Try again, holding it still against the back of the phone.";
}

/**
 * Writes `url` to the next sticker held to the phone. With `lock`, the sticker is then made permanently read-only so
 * nobody can overwrite it with a different link. Locking can't be undone. Must be called from a tap (user gesture).
 */
export async function writeBadgeSticker(url: string, { lock, signal }: { lock: boolean; signal?: AbortSignal }): Promise<void> {
  const Ctor = Reader();
  if (!Ctor) throw new DOMException("Web NFC is not available", "NotSupportedError");
  const reader = new Ctor();
  await reader.write({ records: [{ recordType: "url", data: url }] }, { overwrite: true, signal });
  if (lock) await reader.makeReadOnly({ signal });
}

/**
 * Listens for stickers until `signal` aborts, calling `onUrl` with each link read. While this runs, Android
 * hands taps to the page instead of opening the link in the browser. Must be started from a tap (user gesture).
 */
export async function scanBadgeStickers(onUrl: (url: string) => void, onError: () => void, signal: AbortSignal): Promise<void> {
  const Ctor = Reader();
  if (!Ctor) throw new DOMException("Web NFC is not available", "NotSupportedError");
  const reader = new Ctor();
  reader.onreading = (e) => {
    for (const r of e.message.records) {
      if ((r.recordType === "url" || r.recordType === "absolute-url") && r.data) onUrl(new TextDecoder().decode(r.data));
    }
  };
  reader.onreadingerror = onError;
  await reader.scan({ signal });
}
