"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { z } from "zod";

const layout = z.object({
  width: z.number().min(204).max(360).default(232),
  rail: z.boolean().default(false),
  compact: z.boolean().default(true),
  closed: z.array(z.string()).max(8).default([]),
  hidden: z.array(z.string()).max(24).default([]),
  shortcuts: z.array(z.string()).max(6).default([]),
  alerts: z.enum(["all", "important", "none"]).default("all"),
  refresh: z.enum(["live", "economy", "manual"]).default("live"),
  motion: z.boolean().default(true),
  seen: z.number().default(0)
});
export type Preferences = z.infer<typeof layout>;
export const defaults = layout.parse({});
export type Profile = { operator?: boolean; workspaceId: string; actorId: string; role: string };
type State = Profile & { settings: Preferences; update: (change: Partial<Preferences>) => void };
const ShellContext = createContext<State>({ workspaceId: "", actorId: "", role: "", settings: defaults, update: () => {} });

export function useShell() {
  return useContext(ShellContext);
}

export function preferenceKey(profile: Profile) {
  return "fabric:preferences:v1:" + encodeURIComponent(profile.actorId) + ":" + encodeURIComponent(profile.workspaceId);
}

function load(key: string) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return { ...defaults, rail: localStorage.getItem("pipes.sidebar") === "collapsed" };
    return layout.parse(JSON.parse(raw));
  } catch {
    return defaults;
  }
}

export function ShellPreferences({ children, ...profile }: Profile & { children: ReactNode }) {
  const key = preferenceKey(profile);
  const [settings, setSettings] = useState(defaults);
  useEffect(() => {
    setSettings(load(key));
    const sync = (event: StorageEvent) => {
      if (event.key === key) setSettings(load(key));
      if (event.key === "fabric:active" && event.newValue && event.newValue !== key) window.location.replace("/dashboard");
    };
    try { localStorage.setItem("fabric:active", key); } catch { /* storage disabled */ }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);
  const update = useMemo(() => (change: Partial<Preferences>) => {
    setSettings((before) => layout.parse({ ...before, ...change }));
  }, []);
  const [activeKey, setActiveKey] = useState("");
  useEffect(() => { setActiveKey(key); }, [key]);
  useEffect(() => {
    if (activeKey === key) {
      try { localStorage.setItem(key, JSON.stringify(settings)); } catch { /* device-only session */ }
    }
  }, [activeKey, key, settings]);
  return <ShellContext.Provider value={{ ...profile, settings, update }}>
    <div data-fabric-workspace={profile.workspaceId} data-density={settings.compact ? "compact" : "comfortable"}
      data-motion={settings.motion ? "auto" : "reduce"} className="fabric-shell flex h-dvh min-h-0 overflow-hidden">
      {children}
    </div>
  </ShellContext.Provider>;
}
