import type { Metadata } from "next";
import { GroupedList, GroupedRow } from "@/components/ui/grouped-list";
import { SettingsShell } from "@/components/settings/SettingsShell";
import { SETTINGS_ITEMS } from "@/components/shell/nav-config";

export const metadata: Metadata = { title: "Settings" };

/** The one Settings row opens here: every workspace page, in one list. */
export default function SettingsIndexPage() {
  return (
    <SettingsShell title="Settings" measure="prose">
      <GroupedList>
        {SETTINGS_ITEMS.map((item) => (
          <GroupedRow key={item.href} href={item.href} title={item.label} />
        ))}
      </GroupedList>
    </SettingsShell>
  );
}
