"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import type { Dispatch } from "@/domain/studio/schedules/dispatch";
import { boundsPacket, reportingSchema, symbol } from "@/domain/studio/schedules/reporting/model";
import { reportingStudy, reportingBundle, type ReportingStudy } from "@/domain/studio/schedules/reporting/study";
import { reportingMetrics } from "@/domain/studio/schedules/reporting/metrics";
import { boundsWitness } from "@/domain/studio/schedules/reporting/solve";
import { reportingProof } from "@/domain/studio/schedules/reporting/proof";
import { checkReporting, maxReportingBytes } from "@/domain/studio/schedules/reporting/check";
import { reportingBook } from "@/domain/studio/schedules/reporting/component";
import { message, useStudio } from "./context";
import { Field, saveFile } from "./controls";
import "./reporting.css";

const initial = (width: number) => ({
  prices: ["3", "5", "4", "6"].slice(0, width), change: "2", budget: "", changes: "",
  loads: Array<string>(width).fill("1"), setup: "0", limit: ""
});
type Inputs = ReturnType<typeof initial>;
const digits = (v: string) => /^\d{1,8}$/.test(v) ? Number(v) : NaN;
const view = (text: string) => text.replaceAll("-", "·");
const units = (value?: number | null) => value == null ? "—" : value.toLocaleString("en-US");
const turns = (v: number[]) => v.join(", ") || "none";

const blank = (v: string) => v === "" ? undefined : digits(v);

function parse(value: Inputs, delay: number) {
  return reportingSchema.safeParse({
    delay, prices: value.prices.map(digits), change: digits(value.change),
    budget: blank(value.budget), changes: blank(value.changes),
    ...(value.limit ? { capacity: { limit: digits(value.limit), loads: value.loads.map(digits), change: digits(value.setup) } } : {})
  });
}

function PriceEditor({ d, value, set }: { d: Dispatch; value: Inputs; set: (v: Inputs) => void }) {
  const field = (label: string, key: Exclude<keyof Inputs, "prices" | "loads">, optional = false) =>
    <Field label={label} inputMode="numeric" maxLength={8} placeholder={optional ? "No limit" : "Required"}
      value={value[key]} onChange={e => set({ ...value, [key]: e.target.value })}/>;
  function stream(label: string, key: "prices" | "loads", i: number) {
    return <Field key={key + i} label={label + " " + symbol(i)} inputMode="numeric" maxLength={7}
      value={value[key][i]} onChange={e => set({
        ...value, [key]: value[key].map((s, k) => k === i ? e.target.value : s)
      })}/>;
  }
  return <details className="drp-inputs">
    <summary>Prices and limits</summary>
    <div className="st-list">
      <small>All turns count, including a fixed start. A changeover occurs when consecutive streams differ.</small>
      <div className="drp-fields">
        {d.streams.map((_, i) => stream("Price", "prices", i))}
        {field("Changeover price", "change")}
        {field("Spend limit", "budget", true)}
        {field("Changeover limit", "changes", true)}
      </div>
      <h3>Shared capacity</h3>
      <small>Enter a capacity to constrain total resource use across the whole order. Include the load of each changeover.</small>
      <div className="drp-fields">
        {field("Capacity", "limit", true)}
        {value.limit && <>{d.streams.map((_, i) => stream("Load", "loads", i))}{field("Changeover load", "setup")}</>}
      </div>
      <Action onClick={() => set(initial(d.streams.length))}>Reset example prices</Action>
    </div>
  </details>;
}

function DelayStrip({ report, choose }: { report: ReportingStudy; choose: (n: number) => void }) {
  const { summary: s, delays } = report;
  const peak = Math.max(1, ...delays.map(row => row.cost ?? 0));
  const label = s.latest === null ? "No delay works"
    : s.latest === delays.length - 1 ? "Works without reports" : "Up to " + s.latest + " extra " + (s.latest === 1 ? "turn" : "turns");
  return <>
    <div className="st-strip"><h3>Worst cost by delay</h3><span>{label}</span></div>
    <div className="drp-delays" role="group" aria-label="Extra turns before reports arrive">
      {delays.map(({ delay, cost, status }) => <SurfaceButton key={delay}
        aria-label={"Delay by " + delay + " turns"} aria-pressed={s.terms.delay === delay} onClick={() => choose(delay)}>
        <span>+{delay}</span><strong>{cost === null ? status === "unresolved" ? "Unknown" : "Blocked" : units(cost)}</strong>
        <i aria-hidden="true">{cost !== null && <b style={{ width: (cost / peak * 100) + "%" }}/>}</i>
      </SurfaceButton>)}
    </div>
    <small>At +0, a report arrives before the next turn. At +{delays.length - 1}, no outside report arrives in time.</small>
  </>;
}

function Diagnosis({ report, choose }: { report: ReportingStudy; choose: (n: number[]) => void }) {
  const { summary: s, delays } = report;
  const best = s.recommendation;
  const cut = s.obstruction;
  const delta = s.cost !== null && delays[0].cost !== null ? s.cost - delays[0].cost : null;
  const change = best && turns(best.control) !== turns(s.control);
  return <>
    <div className="drp-results" role="status">
      <span>Worst cost<strong>{s.cost === null ? s.status === "unresolved" ? "Unresolved" : "Blocked" : units(s.cost)}</strong></span>
      <span>With foresight<strong>{units(s.perfect)}</strong></span>
      <span>Delay cost vs +0<strong>{units(delta)}</strong></span>
      <span>Outside histories<strong>{s.histories}</strong></span>
    </div>
    {s.cost !== null && <p>One policy covers every outside history. Knowing the whole order in advance
      {s.gap ? " would cut worst cost by " + units(s.gap) + "." : " would leave worst cost unchanged."}</p>}
    {cut && <p className="sg-alert">{s.reason === "observation_conflict"
      ? "By turn " + cut.turn + ", " + cut.histories.length + " histories with the same reports (" + view(cut.seen) +
        ") have no common action sequence that still permits a complete response."
      : s.reason === "empty_domain"
        ? "No passing order covers " + view(cut.histories[0]) + ". Review the original measurements."
        : "Every passing order for " + view(cut.histories[0]) + " exceeds a selected limit."}</p>}
    {!!s.unknown && <small>{s.unknown} unresolved orders excluded. If all pass, the best worst cost is {s.optimistic === null
      ? "still infeasible" : units(s.optimistic)}.</small>}
    <div className="drp-advice">
      <span>{best ? "Fewest turns to control · " + turns(best.control) + " · worst cost " + units(best.cost) +
        (best.through === delays.length - 1 ? " without reports" : " through +" + best.through)
        : "No assignment covers all requests with these reservations and limits."}</span>
      {change && <Action onClick={() => choose(best.control)}>Use assignment</Action>}
    </div>
  </>;
}

function Choices({ report, choose }: {
  report: ReportingStudy; choose: (control: number[], delay: number) => void;
}) {
  const { summary, frontier, options, delays } = report;
  if (!frontier.length) return null;
  return <details className="drp-choices">
    <summary>Compare control, cost and delay · {frontier.length} of {options.length * delays.length} cases</summary>
    <p>Select a row to test its latest delay. An early report can wait until it is due. Reserved turns stay outside.</p>
    <div className="drp-frontier">
      <div><span>Control turns</span><span>Worst cost</span><span>Reports</span></div>
      {frontier.map(({ control, cost, through }) => {
        const pick = turns(control);
        const last = through === delays.length - 1;
        return <SurfaceButton key={pick + "-" + through}
          aria-label={"Control " + pick + " at delay " + through + " for " + cost}
          aria-pressed={pick === turns(summary.control) && summary.terms.delay === through}
          onClick={() => choose(control, through)}>
          <span>{pick}</span><span>{units(cost)}</span>
          <span>{last ? "None needed" : "Up to +" + through}</span>
        </SurfaceButton>;
      })}
    </div>
    <small>Rows are tied or offer a tradeoff. No other case uses as few controlled turns,
      costs as little and tolerates as much delay with a strict gain on one measure.</small>
  </details>;
}

function Histories({ report, order }: { report: ReportingStudy; order: (index: number) => void }) {
  const { summary: s, rows, result, table } = report;
  const [history, select] = useState(0);
  const [tick, focus] = useState(0);
  const cursor = rows[history] ? history : 0;
  const row = rows[cursor], chosen = result.selected[cursor];
  const step = Math.min(tick, s.turns.length - 1);
  const now = s.turns[step];
  const seen = row.seen.slice(0, step + 1);
  const count = rows.filter(item => item.seen.startsWith(seen)).length;
  const due = row.seen[step];
  const action = chosen?.actions[step];
  const shared = s.terms.capacity;
  return <div className="st-block st-list drp-history">
    <div className="st-strip">
      <h3>Report history</h3>
      <span>{s.fixed.length ? "Fixed start · " + s.fixed.map(symbol).join("") : "All turns shown"}</span>
    </div>
    <div className="drp-clock" role="group" aria-label="Report timeline">
      <div><span>Turn</span><span>Outside</span><span>Received</span><span>Issue</span></div>
      {s.turns.map((t, i) => <SurfaceButton key={t} onClick={() => focus(i)} aria-label={"Reports at turn " + t} aria-pressed={i === step}>
        <span>{t}</span>
        <span>{view(row.outside[i])}</span>
        <span>{view(row.seen[i])}</span>
        <span>{chosen ? view(chosen.actions[i]) : "·"}</span>
      </SurfaceButton>)}
    </div>
    <p aria-live="polite">Turn {now} · {due === "-" ? "No report due." : "Receive " + due + " from turn " + (now - s.terms.delay - 1) + "."}
      {" "}{count === 1 ? "One history fits." : count + " histories still fit."}
      {" "}{action === "-" ? "Accept any stream." : action ? "Issue " + action + "." : "No complete policy."}</p>
    <small>Outside choices are visible here for review. Only the received row is available to the dispatcher. A dot marks an empty slot.</small>
    <div className="drp-table" data-capacity={!!shared}>
      <div><span>Outside</span><span>Received</span><span>Order</span>{shared && <span>Load</span>}<span>Cost</span></div>
      {rows.map((r, i) => <SurfaceButton key={r.outside} aria-label={"History " + (i + 1) + " of " + rows.length}
        aria-pressed={cursor === i} onClick={() => select(i)}>
        <span>{view(r.outside)}</span><span>{view(r.seen)}</span>
        <span>{chosen ? r.order?.slice(s.fixed.length) : r.passing === 0 ? "None" : r.allowed === 0 ? "Limit" : "Held"}</span>
        {shared && <span>{units(r.load)}</span>}<span>{units(r.cost)}</span>
      </SurfaceButton>)}
    </div>
    <div className="drp-advice">
      <span>{row.allowed} within limits of {row.passing} passing
        {chosen && " · " + chosen.changes + " changeovers"}
        {chosen && shared && " · load " + units(chosen.load) + " of " + units(shared.limit)}</span>
      {chosen && <Action onClick={() => order(chosen.index)}>Review order {chosen.index}</Action>}
    </div>
    {!chosen && table.worlds[cursor].paths.length > 0 && <small>Held orders pass on their own.
      A complete response must also honor the limits and every other history.</small>}
  </div>;
}

function ReviewFile({ d, study, apply }: {
  d: Dispatch; study?: string; apply: (control: number[], value: Inputs, delay: number) => void;
}) {
  const { notify } = useStudio();
  const file = useRef<HTMLInputElement>(null);
  const current = useRef<typeof apply | null>(apply);
  const [busy, wait] = useState(false);
  useLayoutEffect(() => {
    current.current = apply;
    return () => { current.current = null; };
  }, [apply]);
  async function check(source: File) {
    if (busy) return;
    wait(true);
    try {
      if (source.size > maxReportingBytes) throw Error("Choose a reporting study up to 512 KiB.");
      const text = await source.text();
      if (current.current !== apply) return;
      const { terms, control } = checkReporting(d, text, study);
      const shared = terms.capacity;
      apply(control, {
        prices: terms.prices.map(String), change: String(terms.change),
        budget: String(terms.budget ?? ""), changes: String(terms.changes ?? ""),
        limit: String(shared?.limit ?? ""), setup: String(shared?.change ?? 0),
        loads: shared?.loads.map(String) ?? initial(d.streams.length).loads
      }, terms.delay);
      notify("Study matched. Restored the controls, prices and delay.");
    } catch (error) {
      if (current.current === apply) notify(message(error), true);
    } finally { wait(false); }
  }
  return <>
    <Action disabled={busy} onClick={() => file.current?.click()}>Check and restore</Action>
    <input type="file" hidden ref={file} aria-label="Restore reporting study" accept=".json,application/json"
      onChange={event => {
        const source = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (source) void check(source);
      }}/>
  </>;
}

function Files({ report, d, study, apply }: {
  report: ReportingStudy; d: Dispatch; study?: string;
  apply: (control: number[], value: Inputs, delay: number) => void;
}) {
  const { notify, update } = useStudio();
  const complete = report.result.cost !== null;
  function open(action: () => void) {
    try { action(); } catch (error) { notify(message(error), true); }
  }
  function json(file: string, value: unknown) { saveFile(file + ".json", JSON.stringify(value, null, 2)); }
  return <div className="st-block st-list drp-files">
    <h3>Verify or reuse</h3>
    <p>Lean checks {complete ? "the cost and policy" : "that no policy covers the passing orders"}.
      Systems Pro can solve the same finite table from the packet. Both depend on the supplied order results.</p>
    <div className="st-actions">
      <Action onClick={() => open(() => json("reporting", reportingBundle(d, report, study)))}>Study JSON</Action>
      <Action onClick={() => open(() => saveFile("Reporting.lean", reportingProof(d.game, report), "text/plain"))}>Reporting proof</Action>
      <ReviewFile d={d} study={study} apply={apply}/>
      <Action onClick={() => open(() => json("reporting-metrics", reportingMetrics(d, report)))}>Metrics JSON</Action>
      <Action onClick={() => open(() => json("packet", boundsPacket(report.table)))}>Pro packet</Action>
      {complete && <Action onClick={() => open(() => json("witness", boundsWitness(report.result)))}>Pro witness</Action>}
    </div>
    <small>Restore a file against the same study, designs and reservations. Metrics JSON omits names and commands for private tracking.</small>
    {complete && <>
      <small>The draft accepts due reports and clock ticks. Review the timing before mounting it in another system. It cannot issue live commands.</small>
      <div className="st-actions">
        <Action onClick={() => open(() => json("reporting-controller", reportingBook(report, study)))}>Controller JSON</Action>
        <Action primary onClick={() => open(() => {
          const model = reportingBook(report, study);
          update(() => model, "Opened a separate dispatcher with delayed reports.", "States", "");
        })}>Open controller draft</Action>
      </div>
    </>}
  </div>;
}

type Props = {
  d: Dispatch; study?: string; choose: (values: number[]) => void; order: (index: number) => void;
};
export function ReportingPanel({ d, study, choose, order }: Props) {
  const [inputs, set] = useState(() => initial(d.streams.length));
  const [delay, wait] = useState(0);
  const report = useMemo(() => {
    const terms = parse(inputs, delay);
    return terms.success ? reportingStudy(d, terms.data) : undefined;
  }, [d, inputs, delay]);
  return <div className="dispatch-reports">
    <div className="st-block st-list drp-overview">
      <div className="st-strip">
        <h3>Reporting delay</h3>
        <span>{d.paired ? "Two resolutions" : "One resolution"} · {d.verified ? "State checks passed" : "Review state checks"}</span>
      </div>
      <small>Example units · {d.streams.map((name, i) => symbol(i) + " " + name + " × " + inputs.prices[i]).join(" · ")}
        {" · Changeover " + inputs.change}</small>
      <PriceEditor d={d} value={inputs} set={set}/>
      {!report ? <p role="alert" className="sg-alert">Use whole numbers. Prices and loads range from 0 to 1,000,000.
        Total limits go up to 23,000,000 and the changeover limit goes up to 11.</p> : <>
        <DelayStrip report={report} choose={wait}/>
        <Diagnosis report={report} choose={choose}/>
        <Choices report={report} choose={(control, delay) => { choose(control); wait(delay); }}/>
      </>}
    </div>
    {report && <>
      <Histories key={JSON.stringify(d.control)} report={report} order={order}/>
      <Files d={d} study={study} report={report} apply={(control, value, delay) => {
        set(value); wait(delay); choose(control);
      }}/>
    </>}
  </div>;
}
