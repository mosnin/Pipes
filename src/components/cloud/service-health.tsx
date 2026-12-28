"use client";

import { useState } from "react";
import useSWR from "swr";
import { Switch } from "@/components/motion/switch";
import { callApi } from "@/components/runs/run-format";
import { useShell } from "@/components/shell/preferences";
import { Select } from "@/components/ui/select";
import { SurfaceButton } from "@/components/ui/button";
import { GuardReview } from "./guard-review";
import { labels } from "@/domain/cloud/providers/guard-metrics";
import { activeHolds, MIN_CALLS, TARGETS, type Reading, type Snapshot, type MetricPolicy } from "@/domain/cloud/metrics";
import { Action, duration, InputGroup, Jump, Loading, Measures, Notice, percent, Quiet, Refresh, Section, time } from "./ui";

const url = "/api/cloud/metrics";
const label = { insufficient: "Small sample", clear: "Within limits", errors: "Error rate", latency: "High latency", holds: "Connection holds" };

function Configure({ data, save, busy }: { data: Snapshot; save: (p: MetricPolicy) => Promise<void>; busy: boolean }) {
  const [draft, set] = useState(data.policy);
  const change = (p: Partial<MetricPolicy>) => set((before) => ({ ...before, ...p }));
  const available = data.configured && data.linked;
  const supportsGuards=data.guardSchema===1;
  const changed = data.paused || (Object.keys(draft) as Array<keyof MetricPolicy>).some((k) => draft[k] !== data.policy[k]);
  return <Section title="Workspace policy" actions={<Action primary disabled={busy || !changed || (draft.share && !available) || (!!draft.guardPercent&&!supportsGuards)} onClick={() => void save(draft)}>
    {busy ? "Saving…" : data.paused && draft.enabled ? "Reauthorize" : "Save changes"}</Action>}>
    <div className="cloud-policy">
      <div className="cloud-setting">
        <div><h3>Measure service calls</h3><small>Count system and project changes and MCP tools. Excludes prompts, results and account details.</small></div>
        <Switch ariaLabel="Measure service calls" disabled={busy} checked={draft.enabled} onCheckedChange={(enabled) => change({ enabled, share: enabled && draft.share, ...(!enabled?{guardPercent:undefined,shareGuards:false}:{}) })} />
      </div>
      <div className="cloud-setting">
        <div><h3>Alert this workspace</h3><small>Notify members when a completed interval crosses a limit or recovers. Requires {MIN_CALLS} calls.</small></div>
        <Switch ariaLabel="Alert this workspace" checked={draft.enabled && draft.alerts} disabled={busy || !draft.enabled} onCheckedChange={(alerts) => change({ alerts })} />
      </div>
      {draft.enabled && <div className="cloud-thresholds">
        <InputGroup label="P95 latency limit">
          <Select aria-label="P95 latency limit" size="sm" disabled={busy} value={String(draft.latencyMs)}
            onValueChange={(n) => change({ latencyMs: Number(n) })} options={TARGETS.map((n) => ({ label: duration(n), value: String(n) }))} />
        </InputGroup>
        <InputGroup label="Service error rate">
          <Select aria-label="Service error rate" size="sm" disabled={busy} value={String(draft.errorPercent)}
            onValueChange={(n) => change({ errorPercent: Number(n) })}
            options={[...new Set([1, 2, 5, 10, 15, 20, 25, 50, draft.errorPercent])].sort((a,b) => a-b).map((n) => ({ label: n + "%", value: String(n) }))} />
        </InputGroup>
      </div>}
      {draft.enabled&&<>
        <div className="cloud-setting">
          <div><h3>Count guarded dispatch</h3>
            <small>{supportsGuards?"Count claims, starts and renewals by outcome. Excludes toolkit names, task IDs and worker identities. Each stage needs "+MIN_CALLS+" commands for alerts.":"Update the data service before enabling dispatch measurements."}</small></div>
          <Switch ariaLabel="Count guarded dispatch" disabled={busy||(!supportsGuards&&!draft.guardPercent)} checked={!!draft.guardPercent}
            onCheckedChange={enabled=>change({guardPercent:enabled?10:undefined,shareGuards:false})}/>
        </div>
        {draft.guardPercent&&<div className="cloud-thresholds">
          <InputGroup label="Stop rate threshold">
            <Select aria-label="Stop rate threshold" size="sm" disabled={busy} value={String(draft.guardPercent)}
              onValueChange={value=>change({guardPercent:Number(value)})}
              options={[...new Set([1,2,5,10,15,20,25,50,100,draft.guardPercent])].sort((a,b)=>a-b).map(n=>({value:String(n),label:n+"%"}))}/>
          </InputGroup>
        </div>}
      </>}
      <div className="cloud-setting">
        <div><h3>Share totals with Admetos</h3>
          <small>{available ? "Send counts and response times from complete intervals with at least " + MIN_CALLS + " calls. Reports already handed off cannot be withdrawn." :
            "Requires a linked organization and Admetos Events on the data service."}</small></div>
        <Switch ariaLabel="Share totals with Admetos" checked={draft.share} disabled={busy || !draft.enabled || (!available && !draft.share)}
          onCheckedChange={(share) => change({ share,shareGuards:share&&!!draft.shareGuards })} />
      </div>
      {draft.share&&draft.guardPercent&&<div className="cloud-setting">
        <div><h3>Share dispatch counts</h3>
          <small>Include totals from each stage with at least {MIN_CALLS} fresh guarded commands. Smaller groups remain local.</small></div>
        <Switch ariaLabel="Share dispatch counts" disabled={busy||!available} checked={!!draft.shareGuards}
          onCheckedChange={shareGuards=>change({shareGuards})}/>
      </div>}
    </div>
    {changed && data.policy.enabled && <Quiet>Saving resets the local measurement history and stops pending exports under this policy.</Quiet>}
  </Section>;
}

function Intervals({ rows, current, selected, onSelect, policy }: { policy: MetricPolicy;
  rows: Reading[]; current: number | undefined; selected: number; onSelect: (start: number) => void;
}) {
  const view = rows.find((r) => r.start === selected) ?? rows[0];
  if (!view) return <Quiet>No service calls yet. Make a change to a system or project, or run an MCP tool.</Quiet>;
  return <>
    <Measures values={[
      ["Calls", view.calls, view.mcp + " MCP · " + (view.calls - view.mcp) + " workspace"],
      ["P95 upper bound", duration(view.p95), "Mean " + duration(view.mean)],
      ["Service errors", percent(view.errors / view.calls), view.errors + " of " + view.calls],
      ["Replays", view.replays, "Duplicate receipts"]
    ]} />
    {policy.guardPercent&&<GuardReview key={view.start} row={view} current={view.start===current}
      limit={policy.guardPercent} sharing={policy.share&&policy.shareGuards}/>}
    <div className="cloud-table"><table aria-label="Service intervals">
      <thead><tr><th>Interval start</th><th>Condition</th><th>Calls</th><th>MCP</th><th>P95 ≤</th><th>Peak</th><th>Errors</th><th>Denied</th><th>Conflicts</th><th>Limited</th><th>Invalid</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.start} data-selected={r.start === view.start}>
        <td><SurfaceButton type="button" aria-pressed={view.start === r.start} onClick={() => onSelect(r.start)}><span className="ref">{time(r.start)}</span></SurfaceButton></td>
        <td>{r.start === current ? "Open" : r.partial ? "Partial" : label[r.condition]}</td>
        <td>{r.calls}</td><td>{r.mcp}</td><td>{duration(r.p95)}</td><td>{duration(r.peak)}</td>
        <td>{r.errors}</td><td>{r.denied}</td><td>{r.conflicts}</td><td>{r.limited}</td><td>{r.invalid}</td>
      </tr>)}</tbody>
    </table></div>
    <Quiet>Choose an interval to see its totals. Times cover application processing, capped at two minutes. P95 uses the upper end of each timing bucket.</Quiet>
  </>;
}

export function ServiceHealth({ role, target }: { role: string; target: string | null }) {
  const { settings,workspaceId,actorId } = useShell();
  const { data, error, mutate } = useSWR<Snapshot>([url,workspaceId,actorId], async()=>{
    const reply=await callApi<Snapshot>(url);
    if(!reply.ok)throw Error(reply.message);
    return reply.data;
  }, { keepPreviousData:false,refreshInterval: (current) =>
    settings.refresh === "manual" || !current?.policy.enabled ? 0 : 15_000, shouldRetryOnError: false });
  const [busy, setBusy] = useState(false);
  const [selected, select] = useState(0);
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState("");
  if (!data) return <Loading error={error} retry={mutate} />;
  const admin = ["Owner", "Admin"].includes(role);
  const available = data.policy.enabled && !data.paused;
  const rows = [...(data.current ? [data.current] : []), ...data.closed];
  const held=activeHolds(data.closed,data.policy.guardPercent);
  const requested = target && rows.find((r) => data.epoch + "." + r.start === target);
  const save = async (policy: MetricPolicy) => {
    setFailure(""); setNotice(""); setBusy(true);
    try {
      const reply = await callApi<Snapshot>(url, { method: "PUT", body: { expected: data.epoch, policy } });
      if (!reply.ok) { setFailure(reply.message); return; }
      await mutate(reply.data, false);
      select(0);
      setNotice(policy.enabled ? "Monitoring enabled. New measurements will appear here." : "Monitoring stopped. Local measurements cleared.");
    } finally { setBusy(false); }
  };
  return <>
    <Section title="Service calls" actions={<><Jump href="/settings/trust">Trust and retention</Jump><Refresh run={mutate} /></>}>
      <Notice>{failure || (error ? "Measurements could not refresh. The last known values remain visible." : "")}</Notice>
      <Notice role="status">{notice}</Notice>
      {data.paused ? <Quiet>Monitoring paused when access changed. An administrator can review the policy and reauthorize it.</Quiet>
        : !available ? <Quiet>Monitoring is off. An administrator can enable five-minute summaries for the last hour.</Quiet>
          : <>
            {target && !requested && <Quiet>This interval is no longer available here.</Quiet>}
            {data.guardSchema!==1&&data.policy.guardPercent&&<Quiet>Dispatch counts are unavailable until the data service is updated.</Quiet>}
            {held.length>0&&<Quiet>Waiting for recovery at {held.map(k=>labels[k]).join(", ")}. A full interval with {MIN_CALLS} commands at the affected stage must fall below the stop threshold.</Quiet>}
            <Intervals rows={rows} policy={data.guardSchema===1?data.policy:{...data.policy,guardPercent:undefined}} current={data.current?.start} selected={selected || (requested ? requested.start : 0)} onSelect={select} />
            <Quiet>Last hour · Five-minute intervals · {data.policy.share ? "Sharing eligible totals with Admetos" : "Local only"} · Best effort</Quiet>
          </>}
    </Section>
    {admin ? <Configure key={data.epoch} data={data} save={save} busy={busy} /> :
      <Quiet>Workspace owners and administrators set the limits and sharing policy.</Quiet>}
  </>;
}
