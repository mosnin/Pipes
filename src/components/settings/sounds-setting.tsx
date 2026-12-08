"use client";

import type { ReactNode } from "react";
import { Switch } from "@/components/motion/switch";
import { Card } from "@/components/ui/card";
import { SettingsSection } from "@/components/settings/SettingsShell";
import { setSoundsEnabled, useSoundsEnabled } from "@/lib/sounds";

/** The one sound preference: on by default, off silences every icon. */
export function SoundsSetting(): ReactNode {
  const enabled = useSoundsEnabled();
  return (
    <SettingsSection title="Sounds">
      <Card>
        <div className="p-4">
          <Switch checked={enabled} onCheckedChange={setSoundsEnabled} ariaLabel="Sounds" />
        </div>
      </Card>
    </SettingsSection>
  );
}
