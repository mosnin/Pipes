"use client";

import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import type {Track} from "@/domain/studio/contracts/refine";
import {Input} from "@/components/ui/input";
import {formula} from "./format";

const stop={
  verified:"All levels verified",
  step_limit:"Step limit reached",
  no_rule:"No additional rule found",
  work_limit:"Computation limit reached"
};

export function Refine({run}:{run:(n:number)=>void}){
  const [cap,set]=useState("8");
  const n=Number(cap),ok=Number.isSafeInteger(n)&&n>0&&n<=16;
  return <div className="pc-line pc-auto">
    <span>Refine across levels<small>Follow one checked rule at a time. Review the result before applying it.</small></span>
    <div className="st-actions">
      <label>Steps
        <Input type="number" min={1} max={16} density="compact" aria-label="Rule step limit"
          value={cap} onChange={e=>set(e.target.value)} invalid={!ok}/>
      </label>
      <Action disabled={!ok} onClick={()=>run(n)}>Refine rules</Action>
    </div>
    {!ok&&<span role="alert">Choose 1 to 16 steps.</span>}
  </div>;
}

export function Refinement({track:t,retry}:{track:Track;retry?:(n:number)=>void}){
  return <section aria-label="Refinement steps" className="st-block st-list pc-history">
    <div className="pc-line"><h3>{stop[t.stop]}</h3>
      <span>{t.steps.length} of {t.limit} steps · {t.totals.solves} optimizations</span></div>
    <p>Each rule holds for every installed copy. A stronger promise can expose another gap inside a component.</p>
    {t.steps.map((s,i)=><details key={s.target}>
      <summary>
        <span>{i+1} · {s.definition} · {s.subject}</span>
        <span>{s.before} → {s.after} {s.unit}</span>
        <span>{s.counts.verified}/{s.total} passed</span>
      </summary>
      <div className="st-list">
        <small>{s.scope||"Root"} · {s.check} · signed upper bound ≤ {s.max} {s.unit}</small>
        <code>{formula(Object.fromEntries(Object.entries(s.clause.terms).map(([k,v])=>[k,String(v)])))} ≤ {s.clause.max}</code>
        <small>{s.clause.name} · {s.copies} {s.copies===1?"copy":"copies"} · {s.counts.gap} {s.counts.gap===1?"gap":"gaps"} remaining</small>
        <small title={s.target}>Report {s.source.slice(3,15)} → {s.target.slice(3,15)}</small>
        {retry&&i<t.steps.length-1&&<Action onClick={()=>retry(i+1)}>Replay through step {i+1}</Action>}
      </div>
    </details>)}
    {retry&&t.stop==="step_limit"&&t.limit<16&&<Action onClick={()=>retry(16)}>Continue up to 16 steps</Action>}
    <small>Installed values stayed the same and no previously proved limit regressed. Lower limits use negative weights.</small>
  </section>;
}
