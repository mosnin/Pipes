"use client";

import { useState } from "react";
import type { Agreement, FoldName } from "@/domain/cloud/agreement";
import { cost, duration, Modes, percent, Section } from "./ui";
import "./agreement.css";

const messages: Record<Agreement["reason"], string> = {
  overlap: "These cases overlap a previous comparison. Check again on new incidents.",
  no_split: "One split has no families. Register a broader sample.",
  failures: "One or more projects stopped. They count as misses. Inspect those runs before comparing.",
  regression: "Some cases that passed on the baseline now fail. Open Regressions under Cases to inspect the projects.",
  small: "Use at least two development families and six holdout families before drawing a conclusion.",
  floor: "The lower holdout bound falls short of the registered minimum.",
  weak: "The holdout families do not show a clear gain at the 5% level.",
  ready: "The holdout met the comparison criteria. Review new cases and operating cost before a release."
};
const splitNames = [["all","Combined"],["development","Development"],["holdout","Holdout"]] as const;
type Pair = Agreement["all"];
type Arm = Pair["candidate"];
const portion = (hits:number,size:number) => hits + "/" + size;
const change = (n:number) => (n>0 ? "+" : n<0 ? "−" : "") + Number((Math.abs(n)*100).toFixed(1)) + " pp";
const sig = (n:number|null) => n===null ? "Undefined" : String(Number(n.toPrecision(3)));

function Coverage({pair,unit}:{pair:Pair; unit:"cases"|"families"}){
  const matched=pair[unit];
  const count=pair.candidate[unit];
  const baseline=matched.both+matched.losses, candidate=matched.both+matched.gains;
  const label=unit==="families" ? "Families" : "Cases";
  const direction=candidate===baseline?"flat":candidate>baseline?"up":"down";
  return <div className="family-series" data-change={direction} data-unit={unit}>
    <div><strong>{label}</strong><span>{portion(baseline,count)} → {portion(candidate,count)}</span><b>{change(matched.change)}</b></div>
    <div className="family-line" aria-hidden="true">
      <i style={{left:100*Math.min(candidate,baseline)/count+"%",width:100*Math.abs(matched.change)+"%"}} />
      <span style={{left:100*baseline/count+"%"}} /><b style={{left:100*candidate/count+"%"}} />
    </div>
    <small>{matched.gains} gained · {matched.losses} lost · {matched.both} passed both · {matched.neither} passed neither</small>
  </div>;
}

function reportRows(pair: Pair) {
  const rows: [string,(a:Arm)=>number|string][] = [
    ["Reliable families",a=>percent(a.interval.estimate)],
    ["95% Wilson interval",a=>percent(a.interval.lower)+" – "+percent(a.interval.upper)],
    ["Mean family accuracy",a=>percent(a.meanFamilyAccuracy)],
    ["Cases passing every run",a=>portion(a.reliableCases,a.cases)],
    ["Cases with mixed results",a=>a.unstable],
    ["Correct trials",a=>portion(a.correct,a.observations)],
    ["Trial accuracy",a=>percent(a.accuracy)],
    ["Failed or canceled",a=>a.failures],
  ];
  if(pair.candidate.categories)rows.push(
    ["Reference classes",a=>a.categories!.classes],
    ["Balanced accuracy",a=>percent(a.categories!.balanced)],
    ["Cohen’s κ",a=>sig(a.categories!.kappa)],
    ["Outside label set",a=>a.categories!.outside]
  );
  rows.push(["Project p95",a=>duration(a.p95Ms)],["Spend",a=>cost(a.costMicros)]);
  return rows;
}

function Breakdown({pair}:{pair:Pair}){
  const d=pair.sensitivity;
  const flip=pair.cases.change*pair.families.change<0;
  return <>
    <div className="family-notes">
      <div className="family-key"><span>Baseline</span><span>Candidate</span><small>0 – 100%</small></div>
      <Coverage pair={pair} unit="cases"/>
      <Coverage pair={pair} unit="families"/>
      {flip&&<p className="family-reversal">The result reverses when related cases count together.</p>}
      {d&&<p className="family-variation">Removing one family at a time moves the case change between {change(d.low)} and {change(d.high)}.
        {" "}Standard error by family is {change(d.se).replace("+","")}, compared with {change(d.naiveSe).replace("+","")} assuming independent cases.</p>}
      <p>One miss fails a whole family. Changes are in percentage points. The paired family test gives
        {" "}p = {sig(pair.families.p)} (two-sided exact sign test).</p>
    </div>
    <div className="family-readout">
      <table aria-label="Agreement statistics">
        <thead><tr><th>Measure</th><th>Baseline</th><th>Candidate</th></tr></thead>
        <tbody>{reportRows(pair).map(([name,measure])=><tr key={name}>
          <th scope="row">{name}</th><td>{measure(pair.baseline)}</td><td>{measure(pair.candidate)}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </>;
}

export function AgreementView({study}:{study:Agreement}){
  const [split,select]=useState<FoldName>("all");
  const report=study[split];
  const test=study.holdout?.candidate;
  return <Section title="Case families" actions={<a className="cloud-action" download="fabric1-agreement.json"
    href={"data:application/json;charset=utf-8,"+encodeURIComponent(JSON.stringify(study,null,2))}>Export aggregates</a>}>
    <div className="family-review">
      <div className="family-notes">
        <p><strong>{study.review?"Ready for review":"Hold"}</strong> · {messages[study.reason]}</p>
        <small>Whole study · {study.reference==="reviewed"?"Declared independently reviewed":"Registered answers"}
          {" · "}{test?"Holdout lower bound "+percent(test.interval.lower):"No holdout"} · {study.minimum}% minimum</small>
        <Modes label="Family split" choices={splitNames} value={split} onSelect={select}/>
      </div>
      <div aria-live="polite" aria-atomic="true">
        {report?<Breakdown pair={report}/>:<p className="family-notes">No families in this split.</p>}
      </div>
      <details className="family-notes"><summary>How to read this study</summary>
        <p>Every repetition must pass for a case to count. A family groups related cases and gets one vote.
          Mean family accuracy averages the trial accuracy of each family with equal weight.
          Failed and canceled projects count as misses.</p>
        <p>Standard errors describe the case difference when at least two families are present.
          Small samples and very uneven groups can distort them. The range after dropping each family is a sensitivity check.
          Neither measure decides release readiness.</p>
        <p>The split uses the registered family keys. Variants stay together.
          The interval and paired test assume independent families. Larger families face more chances to fail.
          Holdout results can guide a review if the cases stayed out of tuning.</p>
        {study.all.candidate.categories&&<p>Balanced accuracy averages recall across reference classes.
          Cohen’s κ adjusts for chance agreement across trials. It is undefined when chance agreement is one.
          Unrecognized replies and failed runs count as separate non-reference classes.</p>}
        <p>The export contains totals and estimates for all three views. It omits prompts, answers, family keys and project IDs.
          Small groups can still reveal outcomes. Share only with authorized reviewers.</p>
      </details>
    </div>
  </Section>;
}
