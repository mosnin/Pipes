"use client";

import { useState } from "react";
import useSWR from "swr";
import { Select } from "@/components/ui/select";
import { ArrowRight, ChevronRight } from "@/components/ui/icon";
import type { Version } from "@/domain/cloud/records";
import type { Overview } from "@/domain/cloud/overview";
import { nextChange, type ChangePage, type ChangeSpec } from "@/domain/cloud/upgrade";
import { useAction, useCloud, useRecord } from "./data";
import { Action, canEdit, CloudLink, CloudTitle, cost, duration, Facts, InputGroup, Jump, Loading,
  Measures, Modes, Notice, percent, Quiet, Refresh, Section, short, State } from "./ui";
import "./upgrade.css";

const system = (id: string) => "/systems?version=" + id;
const inspect = (root: string, path: string, replacement?: string) =>
  system(root) + "&impact=1&path=" + encodeURIComponent(path) + (replacement ? "&replacement=" + encodeURIComponent(replacement) : "");
const ratio = (a: number, b: number) => a + " → " + b;
const noun = (n: number, word: string) => n + " " + word + (n === 1 ? "" : "s");
const limit = 12;

function Decisions({ previous }: { previous: ChangePage["origin"]["previous"] }) {
  if (!previous?.length) return null;
  return <details className="mt-2"><summary className="cursor-pointer">Earlier decisions ({previous.length})</summary>
        {previous.map((p) => <div className="cloud-actions py-1" key={p.review}>
          <CloudLink className="ref" href={system(p.published)}>{p.path} / {short(p.published)}</CloudLink>
          <small>{noun(p.added, "new pair")} · {p.changed} reassigned{p.opens ? " · " + p.opens + " broader" : ""} · {p.heldBack} excluded · {noun(p.removedApprovals, "approval")} removed</small>
          {p.evaluation && <CloudLink className="ref" href={"/evaluations?report=" + p.evaluation}>Evaluation {short(p.evaluation)}</CloudLink>}
        </div>)}
      </details>;
}

export function UpgradeSource({ version }: { version: Version }) {
  const u = version.upgrade;
  if (!u) return null;
  const follow = nextChange(u, version.id);
  return <div className="cloud-bar">
    <div className="min-w-0">
      <div>Component change · <code>{u.path}</code></div>
      <small>At this level · {noun(u.added, "new pair")} · {u.changed} reassigned{u.opens ? " · " + u.opens + " broader" : ""} · {noun(u.heldBack, "excluded port")} · {noun(u.removedApprovals, "approval")} removed</small>
      <Decisions previous={u.previous} />
    </div>
    <div className="cloud-actions">
      <Jump href={inspect(u.root, u.path, u.replacement)}>Review change</Jump>
      {version.state === "published" && follow && <Jump primary href={inspect(follow.root, follow.path, follow.replacement)}>Continue to parent<ArrowRight /></Jump>}
    </div>
  </div>;
}

export function Usages({ value }: { value: Version }) {
  const result = useRecord("usages", value.id);
  const data = result.data;
  return <>
    <CloudTitle title="Where used" subline={value.plan.name + " / " + short(value.id)}>
      <Jump href={system(value.id)}>Back to system</Jump>
    </CloudTitle>
    {!data ? <Loading error={result.error} retry={result.mutate} /> :
      <Section title={noun(data.occurrences, "instance") + " in " + noun(data.items.length, "version")} actions={<Refresh run={result.mutate} />}>
        {data.items.length === 0 && <Quiet>No containing versions found.</Quiet>}
        {data.items.map((item) => <div className="change-use" key={item.parent}>
          <div>
            <CloudLink href={system(item.parent)} className="ref">{item.name}</CloudLink>
            <div><State value={item.state} /> <small> / {short(item.parent)}</small></div>
          </div>
          <div>{item.paths.map((path) => <CloudLink key={path} className="change-open" href={inspect(item.parent, path)}>
            <code>{path}</code><ChevronRight />
          </CloudLink>)}</div>
        </div>)}
        <Quiet>Each path identifies one instance. Enclosing versions can share the same inner instance. {data.more && "Results are partial. "}
          {data.legacy && "Earlier versions without a usage index are checked only in the recent history window."}</Quiet>
      </Section>}
  </>;
}

type ChangeTab = "results" | "boundary" | "simulation";
function Boundary({ data }: { data: ChangePage }) {
  const transfers = data.stages.flatMap((s) => s.transfers.map((t) => ({ ...t, path: s.path })));
  return <>
    {transfers.length ? <div className="cloud-table"><table>
      <thead><tr><th>Link</th><th>Selection</th><th>Shared</th><th>Renumbered</th><th>Excluded ports</th></tr></thead>
      <tbody>{transfers.map((t) => <tr key={[t.path, t.from, t.to].join(":")}>
        <td>{t.from} → {t.to}<small className="summary">{t.path || "Root"}</small></td>
        <td>{t.direction}</td><td>{t.shared}</td><td>{t.renumbered}</td>
        <td>{t.heldBack.map((p) => <code className="block" key={p}>{p}</code>)}{!t.heldBack.length && "—"}</td>
      </tr>)}</tbody></table></div> : <Quiet>No result connections enter or leave this branch.</Quiet>}
    <Quiet>Original port selections follow the local task ID within each instance. Excluded outputs can delay a dependent task without passing their results.</Quiet>
    <Section title="Execution changes">
      <div className="cloud-pad"><Facts values={[
        ["Approvals removed", data.removedApprovals.join(", ") || "None"],
        ["External actions added", data.addedActions.join(", ") || "None"],
        ["Connection changes",data.connections.length?data.connections.map(t=><div key={t.task}>{t.task} · {t.before??"None"} → {t.after??"None"}</div>):"None"],
        ["Revised tasks", data.access.modified.join(", ") || "None"],
        ["Workflow pins", data.workflows.length ? data.workflows.map((w) =>
          <div key={w.id}>{w.id} · {w.before ? short(w.before) : "—"} → {w.after ? short(w.after) : "—"}</div>) : "Unchanged"]
      ]} /></div>
    </Section>
  </>;
}

function Performance({ data }: { data: ChangePage }) {
  const { before: a, after: b } = data.forecast;
  const last = data.stages.at(-1)!;
  const rows = [
    ["Simulated completions", a.passed + " / " + a.trials, b.passed + " / " + b.trials],
    ["95% lower bound", percent(a.lower), percent(b.lower)],
    ["P95 time", duration(a.p95Ms), duration(b.p95Ms)],
    ["Mean cost", cost(a.meanCostMicros), cost(b.meanCostMicros)],
    ["Peak leases", last.before.leases, last.after.leases],
    ["Approval steps", last.before.approvals, last.after.approvals],
    ["External actions", last.before.effects, last.after.effects],
    ["Fully funded routes", last.before.funded + " / " + last.before.routes, last.after.funded + " / " + last.after.routes]
  ];
  return <><div className="cloud-table"><table><thead><tr><th>Root system</th><th>Current</th><th>Projected</th></tr></thead>
    <tbody>{rows.map(([label, before, after]) => <tr key={label}><td>{label}</td><td>{before}</td><td>{after}</td></tr>)}</tbody>
  </table></div>
    <Quiet>The two plans face the same 96 scheduling scenarios. Resource peaks use all reachable routes with retries. A separate evaluation tests each saved version. Answer quality needs independent cases.</Quiet></>;
}

type Exposure = ChangePage["cases"][number];
function RouteExample({ route, title }: { route: Exposure["example"]; title: string }) {
  return <details><summary>{title}</summary>{route.length ?
    route.map((d) => <div key={d.task}>{d.task} → {d.route}</div>) : <div>Unconditional</div>}
  </details>;
}

function Participant({ detail }: { detail: NonNullable<Exposure["participant"]> }) {
  const describe = (a: typeof detail.before) =>
    [a.role, a.kind, a.effect === "read" ? "read only" : "external", a.toolkit,...a.skills, a.workflow, a.pin && short(a.pin)].filter(Boolean).join(" · ");
  return <small className="change-person">{describe(detail.before)} → {describe(detail.after)}</small>;
}

function ResultAccess({ data, turn }: { data: ChangePage; turn: (offset: number) => void }) {
  const { access: { before, after, total } } = data;
  const label = { added: "New reach", removed: "Removed", recipient: "New recipient", source: "New sender", conditions: "Routes changed", direct: "Direct", indirect: "Indirect" };
  return <>
    <div className="cloud-bar">
      <span>{before.direct} → {noun(after.direct, "direct pair")} · {before.pairs} → {noun(after.pairs, "reachable pair")}</span>
      <small>{total.added} added · {total.removed} removed · {total.source + total.recipient} changed
        {total.opens + total.closes > 0 && <> · {total.opens} broader · {total.closes} narrower</>}</small>
    </div>
    {data.cases.length ? <div className="change-results">
      {data.cases.map((e) => <div key={e.from + ">" + e.to}>
        <div><span>{label[e.change]}</span><small>{e.direct ? "Direct" : "Indirect"} · {noun(e.paths, "route")}</small></div>
        <div><code>{e.from}</code><ArrowRight /><code>{e.to}</code></div>
        {e.participant && <Participant detail={e.participant} />}
        {e.opens && <RouteExample title="Newly reachable on" route={e.opens} />}
        {e.closes && <RouteExample title="Previously reachable on" route={e.closes} />}
        {!e.opens && !e.closes && e.example.length > 0 && <RouteExample title="Example route" route={e.example} />}
      </div>)}
    </div> : <Quiet>No result paths or participants changed across this boundary.</Quiet>}
    {(data.offset > 0 || data.more) && <div className="cloud-bar">
      <Action disabled={!data.offset} onClick={() => turn(Math.max(0, data.offset - limit))}>Previous</Action>
      <small>{data.offset + 1}–{data.offset + data.cases.length} of {data.total}</small>
      <Action disabled={!data.more} onClick={() => turn(data.offset + limit)}>Next</Action>
    </div>}
    {total.opens + total.closes > 0 && <Quiet>Examples compare the same choices where decisions have matching options. A new or renamed decision can change which combinations are possible. Verify the decision rules separately.</Quiet>}
    <Quiet>Indirect paths show where results could travel through other tasks on a feasible route. Timing links carry no answers. Project input is shared with every participant.</Quiet>
  </>;
}

function PathReview({ root, data, edit, turn }: { root: Version; data: ChangePage; edit: boolean; turn: (n: number) => void }) {
  const { go } = useCloud();
  const { submit, busy, error } = useAction();
  const [tab, select] = useState<ChangeTab>("results");
  const { origin: u, access, uses, stages, forecast } = data;
  const top = stages.at(-1)!;
  const first = stages[0];
  const title = (path: string) => root.hierarchy?.frames.find((f) => f.path === path)?.name ?? root.plan.name;
  const save = async () => {
    const { root, path, replacement, review } = u;
    const result = await submit("upgrade", { change: { root, path, replacement, review } });
    if (result) go("/evaluations?report=" + result.evaluation.id);
  };
  return <div className="change-review cloud-split">
    <div>
      <Measures values={[
        ["Root tasks", ratio(top.before.tasks, top.after.tasks), noun(stages.length, "parent") + " to review"],
        ["Direct results", ratio(access.before.direct, access.after.direct), noun(u.heldBack, "port") + " excluded"],
        ["New reach", "+" + u.added, noun(u.changed, "pair") + " reassigned"],
        ["Simulated passes", ratio(forecast.before.passed, forecast.after.passed), forecast.before.trials + " scenarios per version"]
      ]} />
      <Section title="Affected systems" actions={<small>Budget includes retries</small>}>
        <div className="change-tree">
          <div className="change-columns"><span>Instance</span><span>Tasks</span><span>Cost ceiling</span><span>Routes funded</span></div>
          {[...stages].reverse().map((s, i) => <div className="change-step" key={s.path} data-next={s === first}>
            <div style={{paddingInlineStart: Math.min(i, 6) * 13}}>
              {i > 0 && <i aria-hidden />}
              <div><CloudLink className="ref" href={system(s.version)}>{title(s.path)}</CloudLink>
                <small>{s.path || "Root"} · {s === first ? "Review first" : "Projected"}</small></div>
            </div>
            <span>{ratio(s.before.tasks, s.after.tasks)}</span>
            <span>{cost(s.after.reserve)}<small>was {cost(s.before.reserve)}</small></span>
            <span>{s.after.funded} / {s.after.routes}</span>
          </div>)}
          <div className="change-leaf">
            <div style={{paddingInlineStart: Math.min(stages.length, 6) * 13}}><i aria-hidden />
              <div><span>{title(u.path)}</span> <small>{u.path}</small></div>
            </div>
            <span className="quiet">Selected instance</span>
          </div>
        </div>
      </Section>
      <div className="cloud-bar"><Modes label="Change evidence" value={tab} onSelect={select}
        choices={[[ "results", "Results" ], [ "boundary", "Ports" ], [ "simulation", "Simulation" ]]} />
        <small>Inside and outside {title(u.path)}</small>
      </div>
      {tab === "results" ? <ResultAccess data={data} turn={turn} /> : tab === "boundary" ? <Boundary data={data} /> : <Performance data={data} />}
    </div>
    <aside className="cloud-panel">
      <h2>Replacement</h2>
      <div className="change-pins">
        <div><small>Current</small><CloudLink href={system(u.source)}>{data.old} · {short(u.source)}</CloudLink></div>
        <div><small>Proposed</small><CloudLink href={system(u.replacement)}>{data.proposed} · {short(u.replacement)}</CloudLink></div>
      </div>
      <Facts values={[["Selected", "1 of " + uses.length + " uses"], ["Published dependencies", data.dependencies], ["New external actions", data.addedActions.length],
        ["Approvals removed", u.removedApprovals], ["Workflow changes", data.workflows.length]]} />
      {!!data.connections.length&&<Notice role="status">{noun(data.connections.length,"connection change")}. Check the affected tasks and verify grants on the proposed version.</Notice>}
      {uses.length > 1 && <details><summary>Unchanged instances ({uses.length - 1})</summary>
        <div className="grid gap-2 pt-2">{uses.filter((p) => p !== u.path).map((p) =>
          <CloudLink className="ref" href={inspect(root.id, p, u.replacement)} key={p}>{p}</CloudLink>)}</div>
      </details>}
      {stages.some((s) => s.after.funded !== s.after.routes) &&
        <Notice>At least one route exceeds the budget with retries. Check each system’s limits.</Notice>}
      <Decisions previous={u.previous} />
      <div className="change-next"><small>First parent</small><h2>{first.name}</h2></div>
      <p>Save a draft and evaluate it on 128 new scenarios. {stages.length > 1 && "Publish each level separately to continue. "}Existing versions and running projects keep their pins.</p>
      {edit && <Action primary disabled={!!busy} onClick={() => void save()}>{busy ? "Evaluating…" : "Draft and evaluate"}</Action>}
      <Notice>{error}</Notice>
      <small>Review <code>{u.review.slice(0, 12)}</code></small>
    </aside>
  </div>;
}

export function ChangeView({ root, data }: { root: Version; data: Overview }) {
  const { params, read, guest } = useCloud();
  const frames = root.hierarchy?.frames ?? [];
  const sample = guest && params.get("network") === "research";
  const initial = params.get("path") ?? (sample ? "effect.review.replica" : "");
  const [path, setPath] = useState(() => initial || frames[0]?.path || "");
  const current = frames.find((f) => f.path === path);
  const options = data.versions.filter((v) => v.state === "published" && v.id !== current?.version && v.id !== root.id);
  const [selected, setSelected] = useState(() => params.get("replacement") ??
    (sample ? options.find((v) => v.name === "Evidence review with conflict check")?.id : undefined) ?? "");
  const replacement = selected !== current?.version ? selected : "";
  const [offset, turn] = useState(0);
  const request: ChangeSpec = { root: root.id, path, replacement };
  const query = new URLSearchParams({ impact: request.root, path, replacement, offset: String(offset) });
  const url = "/api/cloud?" + query.toString();
  const view = useSWR<ChangePage>(current && replacement ? (guest ? "guest:" : "") + url : null, () => read(url) as Promise<ChangePage>,
    { shouldRetryOnError: false, revalidateOnFocus: !guest });
  return <>
    <CloudTitle title="Change impact" subline={root.plan.name + " / " + short(root.id)}>
      <Jump href={system(root.id)}>Back to system</Jump>
      {current && <Jump href={system(current.version) + "&usages=1"}>Where used</Jump>}
    </CloudTitle>
    <div className="cloud-bar change-controls">
      <InputGroup label="Instance">
        <Select aria-label="Instance" size="sm" value={path} disabled={!frames.length} placeholder="No nested components"
          options={frames.map((f) => ({ value: f.path, label: f.path + " / " + f.name }))}
          onValueChange={(value) => { setPath(value); turn(0); }} />
      </InputGroup>
      <InputGroup label="Replacement version">
        <Select aria-label="Replacement version" size="sm" value={replacement} placeholder={replacement ? short(replacement) : "Select a published version"}
          options={options.map((v) => ({ value: v.id, label: v.name + " / " + short(v.id) }))}
          onValueChange={(value) => { setSelected(value); turn(0); }} />
      </InputGroup>
      {current && replacement && <Refresh run={() => void view.mutate()} />}
    </div>
    {!current || !replacement ? <Quiet>Choose a nested instance and a published replacement to inspect their connections, budgets and access.</Quiet> :
      view.error ? <div className="cloud-pad cloud-form"><Notice>{view.error.message}</Notice><div className="cloud-actions">
        <Action onClick={() => void view.mutate()}>Try again</Action>
        {root.hierarchy?.wiring && canEdit(data.workspace.role) && <Jump href={"/systems?compose=1&version=" + root.id}>Open composer</Jump>}
      </div></div> : !view.data ? <Loading /> :
        <PathReview key={view.data.origin.review} root={root} data={view.data} edit={canEdit(data.workspace.role)} turn={turn} />}
  </>;
}
