import { findEvent } from "./events";

/** The fair this site is running for. Set VITE_EVENT to change it (see events.ts). */
export const EVENT = findEvent(import.meta.env.VITE_EVENT);
