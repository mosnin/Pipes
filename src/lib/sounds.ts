"use client";

import { useSyncExternalStore } from "react";
import { playSound, setVolume } from "jiggicons";
import type { JiggiconComponent } from "@/components/ui/icon";

/**
 * Icon sounds: on by default, one per-person setting (Settings, Account,
 * Sounds), kept on this device. Off sets the Jiggicons runtime's volume to 0,
 * so no icon in the app makes a sound.
 *
 * Sounds play only for what the person just did: starting a run, saving a
 * workflow version, copying. Never on hover, navigation, or for what an agent
 * or a teammate did.
 */
const KEY = "pipes:sounds";
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return sessionOverride ?? (window.localStorage.getItem(KEY) !== "off");
  } catch {
    return sessionOverride ?? true;
  }
}

let sessionOverride: boolean | undefined;

export function applySoundsPreference(): void {
  setVolume(read() ? 1 : 0);
}

export function setSoundsEnabled(on: boolean): void {
  try {
    window.localStorage.setItem(KEY, on ? "on" : "off");
    sessionOverride = undefined;
  } catch {
    sessionOverride = on;
  }
  setVolume(on ? 1 : 0);
  for (const listener of listeners) listener();
}

export function useSoundsEnabled(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read,
    () => true,
  );
}

/** Plays an icon's sound for something the person just did, at their chosen volume. */
export function chime(icon: JiggiconComponent): void {
  if (typeof window === "undefined" || !read()) return;
  try {
    applySoundsPreference();
    void Promise.resolve(playSound(icon.icon)).catch(() => undefined);
  } catch {
    // Sound is optional. A blocked audio context must never fail a completed action.
  }
}
