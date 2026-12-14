import type { Metadata } from "next";
import { GroupedList, GroupedRow } from "@/components/ui/grouped-list";
import { SettingsSection, SettingsShell } from "@/components/settings/SettingsShell";
import { SETTINGS_GROUPS } from "@/components/shell/nav-config";

export const metadata: Metadata = { title: "Settings" };

/** The one Settings row opens here: every workspace page, grouped. */
export default function SettingsIndexPage() {
  return (
    <SettingsShell title="Settings">
      {SETTINGS_GROUPS.map((group) => (
        <SettingsSection key={group.label} title={group.label}>
          <GroupedList>
            {group.items.map((item) => (
              <GroupedRow key={item.href} href={item.href} title={item.label} />
            ))}
          </GroupedList>
        </SettingsSection>
      ))}
    </SettingsShell>
  );
}
