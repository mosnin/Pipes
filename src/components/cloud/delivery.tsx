"use client";

import type { ReactNode } from "react";
import type { compareDeliveries } from "@/domain/evals/delivery";
import { CloudLink, cost, Measures, Notice, percent, Progress, Quiet, Section, short } from "./ui";

type Results = ReturnType<typeof compareDeliveries>;
type Window = Results["before"];
type Range = { low: number; high: number };
const format = (value: number) => (Math.abs(value) < 1e-9 ? 0 : value * 100).toLocaleString("en-US", { maximumFractionDigits: 1, signDisplay: "exceptZero" });
const shift = (r?: Range | null) => !r ? "—" : (r.low === r.high ? format(r.low) : format(r.low) + " to " + format(r.high)) + " pp";
const rate = (r: Range | null) => !r ? "—" : r.low === r.high ? percent(r.low) : percent(r.low) + "–" + percent(r.high);

function score(group: Window) {
  return group.count ? <>{group.delivered} / {group.count} <small> · {rate(group.rate)}</small></> : "—";
}

/** Keep short labels and both observations together on phones. For the small
 * delivery windows, transpose the matrix. Trigger lists can grow vertically. */
function ComparisonTable({ columns, rows, groups = false }: {
  columns: string[]; rows: [string, ...ReactNode[]][]; groups?: boolean;
}) {
  return <div className="cloud-table delivery-grid">
    <table className="delivery-wide"><thead><tr>{columns.map((c) => <th scope="col" key={c}>{c}</th>)}</tr></thead>
      <tbody>{rows.map((row) => <tr key={row[0]}>{row.map((cell, i) => <td key={columns[i]}>{cell}</td>)}</tr>)}</tbody>
    </table>
    {groups ? <div className="delivery-narrow">
      {rows.map(([key, weight, previous, current, delta]) => <div key={key} className="delivery-group">
        <span>{key} <small> · {weight} earlier</small></span><strong>{delta}</strong>
        <span><small>Before </small>{previous}</span><span><small>After </small>{current}</span>
      </div>)}
    </div> : <table className="delivery-narrow">
      <thead><tr><th scope="col">Measure</th>{rows.map(([key]) => <th scope="col" key={key}>{key}</th>)}</tr></thead>
      <tbody>{columns.slice(1).map((c, i) => <tr key={c}><td>{c}</td>
        {rows.map((row) => <td key={row[0]}>{row[i + 1]}</td>)}</tr>)}</tbody>
    </table>}
  </div>;
}

export function DeliveryResults({ result, sample, hasHistory, item, unit, dimension }: {
  result: Results; sample: number; hasHistory: boolean; item: (key: string) => string; unit: string; dimension: string;
}) {
  const { comparison, before, after, groups } = result;
  const sides: [string, Window][] = hasHistory ? [["Before", before], ["After", after]] : [["After", after]];
  return <>
    {hasHistory && <Measures values={[
      ["Before", rate(before.rate), before.count + " " + unit], ["After", rate(after.rate), after.count + " " + unit],
      ["Raw change", shift(comparison?.raw), "Percentage points"],
      ["At previous mix", shift(comparison?.adjusted), "By " + dimension.toLowerCase()]
    ]} />}
    {comparison?.reversal && <div className="cloud-bar"><Notice role="status">The direction reverses at the previous mix. Inspect the {dimension.toLowerCase()} groups before drawing a conclusion.</Notice></div>}
    {comparison && comparison.unsupported > 0 && <div className="cloud-bar"><Notice role="status">{percent(comparison.unsupported)} of earlier starts have no matching {dimension.toLowerCase()} in the new window. The range allows any result for those starts.</Notice></div>}
    <Section title="Delivery" actions={<small>First {sample} starts after activation</small>}>
      <ComparisonTable columns={["Window", "Starts", "Delivered", "Open", "Corrected", "Failed", "Canceled", "Cost"]}
        rows={sides.map(([label, g]) => [label, <Progress key={label} label={label + " starts"} value={g.count} total={sample} />,
          g.delivered, g.open, g.corrected, g.failed, g.canceled, g.count ? cost(g.costMicros) : "—"])} />
      <Quiet>Delivered means completed without a recorded correction. Every start counts. A later correction can change the result.</Quiet>
    </Section>
    {hasHistory && groups.length > 0 && <Section title={"Delivery by " + dimension.toLowerCase()}>
      <ComparisonTable groups columns={[dimension, "Earlier mix", "Before", "After", "Change"]}
        rows={groups.map((g) => [g.group, before.count ? percent(g.weight) : "—", score(g.before), score(g.after), comparison ? shift(g.change) : "—"])} />
      <Quiet>The comparison uses the last {sample} starts before activation and the first {sample} after. Each group keeps its earlier share. Ranges allow open work to resolve either way. These observations cannot establish cause.</Quiet>
    </Section>}
    {sides.some(([, g]) => g.exception) && <Section title="Exceptions to inspect">
      <ComparisonTable columns={["Window", "Record", dimension, "Issue", "Cost"]}
        rows={sides.flatMap(([label, g]) => {
          const x = g.exception;
          return x ? [[label, <CloudLink key={x.id} className="ref" href={item(x.id)}>{short(x.id)}</CloudLink>,
            x.group, x.outcome, cost(x.costMicros)] as [string, ...ReactNode[]]] : [];
        })} />
      <Quiet>One example per window. Corrections take priority over failures, then cancellations. Ties favor the largest recorded cost.</Quiet>
    </Section>}
  </>;
}
