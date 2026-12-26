"use client";

import { Input } from "@/components/ui/input";
import { useTheme } from "next-themes";
import type { ReactNode } from "react";
import { Switch } from "@/components/motion/switch";
import { SettingsSection, SettingsShell } from "./SettingsShell";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Saved } from "@/components/ui/icon";
import { chime, setSoundsEnabled, useSoundsEnabled } from "@/lib/sounds";
import { defaults, type Preferences, useShell } from "@/components/shell/preferences";
import { navGroupsFor, SETTINGS_ITEMS } from "@/components/shell/nav-config";

function Row({ label, children, detail }: { label: string; children: ReactNode; detail?: string }) {
  return <div className="flex min-h-11 items-center justify-between gap-4 border-b border-border py-2.5 last:border-b-0">
    <div className="min-w-0"><div className="t-body">{label}</div>{detail && <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>}</div>
    <div className="flex w-39.5 max-w-[48%] shrink-0 items-center justify-end gap-3">{children}</div>
  </div>;
}

const presets: Record<string, Partial<Preferences>> = {
  Personal: { hidden: ["/map", "/models", "/monitor", "/agents"], shortcuts: ["/dashboard", "/templates"], alerts: "important", refresh: "economy" },
  Team: { hidden: [], shortcuts: ["/projects", "/approvals", "/evaluations"], alerts: "all", refresh: "live" },
  Operations: { hidden: ["/templates", "/onboarding"], shortcuts: ["/monitor", "/agents", "/runs", "/approvals", "/settings/rails", "/settings/audit"], alerts: "important", refresh: "live" }
};

export function PreferencesView() {
  const { settings, update } = useShell();
  const { theme, setTheme } = useTheme();
  const sound = useSoundsEnabled();
  const main = navGroupsFor(false).flatMap((group) => group.items).filter((item) => item.href !== "/settings");
  return <SettingsShell title="Preferences" measure="prose" description="Layout and alerts are saved for this workspace on this device. Appearance and sounds apply across workspaces.">
    <SettingsSection title="Appearance">
      <Row label="Theme"><Select aria-label="Theme" size="sm" value={theme ?? "dark"} onValueChange={setTheme}
        options={[{ label: "Dark", value: "dark" }, { label: "Light", value: "light" }, { label: "System", value: "system" }]} /></Row>
      <Row label="Compact rows"><Switch ariaLabel="Compact rows" checked={settings.compact} onCheckedChange={(compact) => update({ compact })} /></Row>
      <Row label="Reduce motion" detail="The system motion preference always takes priority.">
        <Switch ariaLabel="Reduce motion" checked={!settings.motion} onCheckedChange={(reduced) => update({ motion: !reduced })} />
      </Row>
    </SettingsSection>
    <SettingsSection title="Activity">
      <Row label="Notifications" detail="Important updates cover failures and review requests.">
        <Select aria-label="Notifications" size="sm" value={settings.alerts} onValueChange={(alerts) => update({ alerts: alerts as Preferences["alerts"] })}
          options={[{ label: "All activity", value: "all" }, { label: "Important only", value: "important" }, { label: "Off", value: "none" }]} />
      </Row>
      <Row label="System updates" detail="Live updates pause when this tab is hidden.">
        <Select aria-label="System updates" size="sm" value={settings.refresh} onValueChange={(refresh) => update({ refresh: refresh as Preferences["refresh"] })}
          options={[{ label: "Live", value: "live" }, { label: "Every 30 seconds", value: "economy" }, { label: "On demand", value: "manual" }]} />
      </Row>
      <Row label="Sounds" detail="Play a short sound after your own actions.">
        <Button variant="ghost" size="xs" disabled={!sound} onClick={() => chime(Saved)}>Test sound</Button>
        <Switch ariaLabel="Sounds" checked={sound} onCheckedChange={setSoundsEnabled} />
      </Row>
    </SettingsSection>
    <SettingsSection title="Sidebar" description="Apply a starting layout or choose individual pages below. All pages remain available in search.">
      <div className="mb-3 flex flex-wrap gap-2">
        {Object.entries(presets).map(([label, preset]) => <Button key={label} size="xs" variant="secondary"
          onClick={() => update({ ...preset, closed: [], compact: true, rail: false })}>{label}</Button>)}
        <Button variant="ghost" size="xs" onClick={() => update({ ...defaults, seen: settings.seen })}>Reset preferences</Button>
      </div>
      <Row label="Collapse sidebar"><Switch ariaLabel="Collapse sidebar" checked={settings.rail} onCheckedChange={(rail) => update({ rail })} /></Row>
      <Row label={"Width (" + settings.width + " px)"}>
        <Input density="compact" type="range" min={204} max={360} aria-label="Sidebar width" className="w-full" value={settings.width} onChange={(e) => update({ width: Number(e.target.value) })} />
      </Row>
      {[...main, ...SETTINGS_ITEMS].map(({ label, href }) => {
        const setting = href.startsWith("/settings/");
        const shortcuts = settings.shortcuts.filter((path) => path !== href);
        const hidden = settings.hidden.filter((path) => path !== href);
        const value = settings.shortcuts.includes(href) ? "pin" : !setting && settings.hidden.includes(href) ? "hide" : "default";
        const options = [{ label: setting ? "In settings" : "Show", value: "default" }];
        if (!setting) options.push({ label: "Hide", value: "hide" });
        if (shortcuts.length < 6 && href !== "/onboarding") options.push({ label: "Pin to top", value: "pin" });
        return <Row label={label} key={href}><Select size="sm" aria-label={label + " in sidebar"} value={value} options={options}
          onValueChange={(action) => update({
            shortcuts: action === "pin" ? [...shortcuts, href] : shortcuts,
            hidden: action === "hide" ? [...hidden, href] : hidden,
            closed: action === "pin" ? settings.closed.filter((name) => name !== "Pinned") : settings.closed
          })} /></Row>;
      })}
    </SettingsSection>
  </SettingsShell>;
}
