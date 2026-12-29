import type { RecoveryReport } from "@/lib/convex/recovery";
import { SettingsSection } from "@/components/settings/SettingsShell";
import { RecordTable } from "@/components/settings/record-table";

const fields = [
  ["timeouts", "Timed out"],
  ["attempts", "Sent again"],
  ["responses", "Success replies"],
  ["unavailable", "Unconfirmed"],
  ["limited", "Over budget"],
  ["cancelled", "Cancelled"]
] as const;

export function DocumentRecovery({ report }: {report: RecoveryReport}) {
  const {read, write, available, ceiling} = report;
  return (
    <SettingsSection
      title="Document recovery"
      action={<span className="t-caption text-ink-2 tabular-nums">{available} of {ceiling} retries available</span>}
      description={<>All workspaces on this server instance since {new Date(report.since).toLocaleString()}. Counts reset on restart. The activity date filter does not apply.</>}
    >
      <RecordTable
        columns={[{label: "Outcome", className:"w-1/2"}, {label:"Reads",numeric:true}, {label:"Writes",numeric:true}]}
        rows={fields.map(([key,label]) => ({key, cells:[label,read[key],write[key]]}))}
        footer={false} empty={null}
      />
      <p className="t-caption text-ink-3 mt-2 max-w-[90ch]">
        Only confirmed function timeouts qualify for one retry. A success reply can still report a revision conflict.
        Unconfirmed replies include large results and connection failures. Check the project receipt before trying again.
      </p>
    </SettingsSection>
  );
}