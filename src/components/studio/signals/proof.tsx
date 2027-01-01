"use client";
import { useState } from "react";
import { Action } from "@/components/cloud/ui";
import { certificate } from "@/domain/studio/recourse/record";
import { saveFile } from "../controls";
import { fraction } from "../invariance/display";
import type { Panel } from "./compare";

export function Proof({s,exact}:Panel){
  const {matrix:m,solution:r,trial,work}=s;
  const [tie,select]=useState(false);
  const result=certificate(s,tie);
  const answer=result.answer;
  const fmt=(v:typeof trial.fee)=>fraction(v,exact);
  return <div className="iv-layout sig-proof">
    <div>
      <div className="st-strip"><h3>{answer.status==="infeasible"?"Conflicting conditions":tie?"Mean at the minimum ceiling":"Worst cost before fees"}</h3>
        {r.status==="optimal"&&<Action aria-pressed={tie} onClick={()=>select(!tie)}>{tie?"Show worst cost":"Show tie break"}</Action>}
      </div>
      <div className="iv-cell" data-bad={answer.status==="infeasible"}>
        <span>{answer.status==="infeasible"?"Contradiction":"Matching lower bound"}</span>
        <strong>{answer.status==="infeasible"?"0 ≤ −"+fmt(answer.gap):fmt(answer.cost)}</strong>
      </div>
      <p className="iv-note">{answer.status==="infeasible"?
        "No combination of commands meets the selected requirements. Adding these weighted rows cancels every command and leaves a negative upper bound.":
        "The proposed commands meet every condition. The weighted rows prove that no permitted choice costs less."}</p>
      {answer.dual.map(({row,multiplier})=>{
        const p=result.rows[row];
        return <details key={p.id}>
          <summary><span>{p.id}</span><strong>× {fmt(multiplier)}</strong></summary>
          {p.a.map((v,i)=>v.n!==0n&&<div className="iv-cell" key={i}><span>{m.columns[i]}</span><strong>{fmt(v)}</strong></div>)}
          <div className="iv-cell"><span>Upper bound</span><strong>{fmt(p.b)}</strong></div>
        </details>;
      })}
      <div className="st-strip"><small>{answer.dual.length} weighted rows</small>
        <Action onClick={()=>saveFile("signals-"+trial.key+(tie?"-mean":"-worst")+".json",JSON.stringify(result))}>Export certificate</Action>
      </div>
    </div>
    <aside className="iv-side">
      <div className="st-strip"><h3>Selected policy</h3><small>{trial.key}</small></div>
      <div className="iv-cell"><span>Inequalities</span><strong>{result.rows.length}</strong></div>
      <div className="iv-cell"><span>Variables including ceiling</span><strong>{m.n}</strong></div>
      <div className="iv-cell"><span>Euler step</span><strong>{s.euler?fmt(s.step)+" "+s.timeUnit:"Continuous only"}</strong></div>
      <div className="iv-cell"><span>Rounded commands</span><strong>{s.decimal?"Rechecked":r.status==="optimal"?"Exact only":"—"}</strong></div>
      <div className="st-strip"><h3>Entire search</h3></div>
      <div className="iv-cell"><span>Cases across signal sets</span><strong>{work.states}</strong></div>
      <div className="iv-cell"><span>Local corners</span><strong>{work.corners}</strong></div>
      <div className="iv-cell"><span>Linear programs</span><strong>{work.queries}</strong></div>
      <p className="iv-note">An exported proof checks one set of inequalities. Reopen the replay with its original system to regenerate the entire comparison. The tie break minimizes the mean across equally weighted report categories, without assuming observed frequencies.</p>
    </aside>
  </div>;
}
