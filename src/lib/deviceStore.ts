// What this device keeps in localStorage, shared by every open tab. Phones open a new tab for each badge scanned with
// the camera, so screens always read and change the stored copy itself, never one they loaded earlier: a tab left open
// in the background would otherwise overwrite what a newer tab saved.
import { useCallback, useSyncExternalStore } from "react";

const CHANGED = "badgein:stored";
/** Values that couldn't be written (storage blocked or full). They last until the page closes. */
const unsaved = new Map<string, string>();

export function readItem(key: string): string | null {
  if (unsaved.has(key)) return unsaved.get(key)!;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeItem(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
    unsaved.delete(key);
  } catch {
    unsaved.set(key, value);
  }
  window.dispatchEvent(new CustomEvent(CHANGED, { detail: key }));
}

export function removeItem(key: string) {
  unsaved.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {
    /* storage blocked: nothing was stored */
  }
  window.dispatchEvent(new CustomEvent(CHANGED, { detail: key }));
}

/** The stored text under `key`, kept up to date when this tab or another one changes it. */
export function useStored(key: string): string | null {
  const subscribe = useCallback(
    (changed: () => void) => {
      const here = (e: Event) => (e as CustomEvent).detail === key && changed();
      const otherTab = (e: StorageEvent) => (e.key === key || e.key === null) && changed();
      window.addEventListener(CHANGED, here);
      window.addEventListener("storage", otherTab);
      // Phones can pause background tabs, which then miss the event above.
      document.addEventListener("visibilitychange", changed);
      return () => {
        window.removeEventListener(CHANGED, here);
        window.removeEventListener("storage", otherTab);
        document.removeEventListener("visibilitychange", changed);
      };
    },
    [key],
  );
  return useSyncExternalStore(subscribe, () => readItem(key));
}
