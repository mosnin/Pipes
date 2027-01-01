import {SettingsSection} from "@/components/settings/SettingsShell";
import {RecordTable} from "@/components/settings/record-table";
import type {ClaimReport} from "@/domain/studio/sweep/claims";

const fields=[
  ["active","Open windows"],
  ["waiting","Waiting now"],
  ["submitted","Lease requests sent"],
  ["joined","Calls that waited"],
  ["observed","Found a lease or receipt"],
  ["refresh","Need a fresh check"],
  ["limited","Over capacity"],
  ["expired","Windows timed out"]
] as const;

export function SweepClaims({report}:{report:ClaimReport}){
  const {limits}=report;
  return <SettingsSection title="Design search claims"
    action={<span className="t-caption text-ink-2 tabular-nums">{limits.waitMs/1000} s window</span>}
    description={<>All workspaces on this server instance since {new Date(report.since).toLocaleString()}. Refresh for current counts. Restarting resets them.</>}>
    <RecordTable columns={[{label:"Claim activity"},{label:"Count",numeric:true}]}
      rows={fields.map(([key,label])=>({key,cells:[label,report[key]]}))} footer={false} empty={null}/>
    <p className="t-caption text-ink-3 mt-2 max-w-[90ch]">
      Up to {limits.perGroup} calls can wait on one group. When the window closes each checks the stored lease or receipt.
      A timeout can leave the result unknown. Check the group before submitting work again.
    </p>
  </SettingsSection>;
}
