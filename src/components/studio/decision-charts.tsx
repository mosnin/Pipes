"use client";

import { useState } from "react";
import { SurfaceButton } from "@/components/ui/button";
import { Action } from "@/components/cloud/ui";
import { bits,includes,type Cell,type Node } from "@/domain/studio/decision/policy";
import { options, type Position } from "@/domain/studio/decision/review";
import type { Analysis } from "@/domain/studio/decision/simulate";
import type { Settings } from "@/domain/studio/evaluate";
import { describe } from "@/domain/studio/projection";
import { number,reading,useStudio } from "./context";
import { Menu } from "./controls";

export function names(mask:number,label="M") {return bits(mask).map(k=>label+(k+1)).join(", ") || "None";}
export function values(item:Settings) {
  return Object.entries(item).map(([k,x])=>k+" "+number(x)).join(" · ")||"Installed settings";
}
export const credit=(v:number)=>number(v)+(v===1?" credit":" credits");
const precise=(x:number)=>Number(x.toPrecision(7)).toString();
const bounds=(b:Cell,fmt:(x:number)=>string)=>
  b.low===b.high?"= "+fmt(b.low):(b.closedLow?"[":"(")+fmt(b.low)+", "+fmt(b.high)+(b.closedHigh?"]":")");
const outcome=(next:Node)=>next.actions?names(next.actions,"A"):next.probe!==undefined?"Test "+(next.probe+1):"Unresolved";

export function Windows({data,mask,test,value}:{data:Analysis;mask:number;test:number;value?:number}){
  const {a}=useStudio();
  const sensor=data.spec.tests[test],probe=data.matrix.probes[test];
  const available=probe.bands.flatMap((b,k)=>includes(mask,k)&&b?[b]:[]);
  if(!available.length)return <p>No compatible test predictions.</p>;
  const low=Math.min(...available.map(b=>b.low)),high=Math.max(...available.map(b=>b.high));
  const fraction=(x:number)=>100*(x-low)/(high-low);
  const visible=value!==undefined && Number.isFinite(value) && value>=low && value<=high;
  const matched=visible?probe.bands.reduce((m,b,i)=>b&&value>=b.low&&value<=b.high?m|(mask&(1<<i)):m,0):0;
  const ticks=[0,.25,.5,.75,1];
  return <div className="dm-windows">
    <div className="st-strip"><h3>{describe(a,sensor.path)} · {reading(sensor.at,data.spec.timeUnit)}</h3>
      <small>± {reading(sensor.tolerance,sensor.unit)}</small></div>
    <div className="dm-ruler">
      <div className="dm-span dm-scale">
        <span/>
        <div>{ticks.map(x=><small key={x} style={{left:x*100+"%"}}>{number(low+x*(high-low))}</small>)}</div>
        <span>{sensor.unit||"Unitless"}</span>
      </div>
      {bits(mask).map(i=>{
        const b=probe.bands[i];
        const mid=data.signals[i][test].fine!;
        return <div className="dm-span" key={i} title={values(data.spec.worlds[i])}>
          <strong>M{i+1}</strong>
          <div>
            {ticks.map(x=><i className="dm-mark" key={x} style={{left:x*100+"%"}}/>)}
            {b && <span className="dm-band" data-active={value===undefined || includes(matched,i)}
              title={precise(b.low)+" – "+precise(b.high)}
              style={{left:fraction(b.low)+"%",width:fraction(b.high)-fraction(b.low)+"%"}}/>}
            {b && <span className="dm-point" style={{left:fraction(mid)+"%"}}/>}
            {visible && <i className="dm-needle" style={{left:fraction(value)+"%"}}/>}
          </div>
          <small>{b?precise(b.low)+" – "+precise(b.high):"Unavailable"}</small>
        </div>;
      })}
    </div>
    {value!==undefined && Number.isFinite(value)?<small role="status">{reading(value,sensor.unit)} · {matched?names(matched)+" remain possible":"Outside the predicted intervals"}</small>:
      <small>The dot marks the half-step prediction. Each interval includes both predictions, the tolerance and one extra step difference.</small>}
  </div>;
}

export function DecisionTree({data,mask}:{data:Analysis;mask:number}) {
  const {a}=useStudio();
  const [path,open]=useState<number[]>([]);
  const current=path.at(-1)??mask;
  const node=data.policy.solve(current),i=node.probe;
  const sensor=i!==undefined?data.spec.tests[i]:undefined;
  const children=i!==undefined?options(data,current,i):[];
  return <div className="st-list">
    <div className="st-strip"><h3>Possible next steps</h3>
      {path.length>0 && <Action onClick={()=>open(path.slice(0,-1))}>Back one level</Action>}
    </div>
    {path.length>0 && <p>Exploring {names(current)}. Recorded readings are unchanged.</p>}
    {i!==undefined&&sensor?<div className="dm-tree">
      <div className="dm-root">
        <small>Test {i+1} · {credit(sensor.cost)}</small><strong>{describe(a,sensor.path)}</strong>
        <small>{reading(sensor.at,data.spec.timeUnit)} · {sensor.unit||"Unitless"}</small>
      </div>
      <div className="dm-shoots">
        {children.map((branch,k)=><SurfaceButton surface="studioOutcome" key={k}
          title={bounds(branch,String)+" · "+names(branch.remaining)} aria-label={"Explore range "+(k+1)}
          onClick={()=>open([...path,branch.remaining])}>
          <span>{bounds(branch,precise)}<small>{names(branch.remaining)}</small></span>
          <span data-state={branch.next.actions?"pass":""}>{outcome(branch.next)}
            <small>{branch.next.actions?"Common action":credit(branch.next.cost!)+" left to test"}</small></span>
        </SurfaceButton>)}
      </div>
    </div>:node.actions?<div>
      {bits(node.actions).map(k=><div className="st-result" key={k}><strong>A{k+1}</strong><span>{values(data.spec.actions[k])}</span></div>)}
      <p>All remaining models admit these actions. The next decision needs no additional measurement.</p>
    </div>:<p>No sequence can guarantee an action for every reading.</p>}
    {children.length>0 && <small>Explore a branch to see the next test or common action. Brackets include a limit and parentheses exclude it. The display rounds values. Enter the actual reading to classify it.</small>}
  </div>;
}

const issue:Record<string,string>={criteria:"Model check",target:"Outside target",signal:"Signal drift",calculation:"Simulation failed",
  drift:"Measurement drift",timing:"Timing",sequence:"Order"};
export function ActionMatrix({data,mask}:{data:Analysis;mask:number}) {
  const {spec,matrix}=data;
  return <div className="st-list">
    <div className="st-strip"><h3>Action compatibility</h3><small>{reading(spec.target.min,spec.target.unit)} to {reading(spec.target.max,spec.target.unit)}</small></div>
    <div className="dm-matrix">
      <table><thead><tr><th>Model</th>{spec.actions.map((x,j)=><th key={j} title={values(x)}>A{j+1}</th>)}</tr></thead>
        <tbody>{spec.worlds.map((world,i)=><tr key={i} data-muted={!includes(mask,i)}>
          <th title={values(world)}>M{i+1}</th>
          {spec.actions.map((action,j)=>{
            const r=data.responses[i][j],ok=includes(matrix.actions[i],j);
            return <td key={j} data-state={ok?"pass":""} title={r.error??values(action)}>
              {number(r.fine)}<small>{ok?"Pass":r.reasons.map(s=>issue[s]??s).join(" · ")}</small>
            </td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
    <small>Values use the half step. A pass requires both steps to meet the target and the other model requirements. Dim rows were excluded by a reading.</small>
    <h3>Action settings</h3>
    <div>{spec.actions.map((row,k)=><div key={k} className="st-result"><strong>A{k+1}</strong><span>{values(row)}</span></div>)}</div>
  </div>;
}

export function Tests({data,state,index,select}:{data:Analysis;state:Position;index:number;select:(i:number)=>void}) {
  const {a}=useStudio();
  return <div className="st-block st-list">
    <div className="st-strip"><h3>Compare next tests</h3><small>Includes the cost of later tests</small></div>
    {state.alternatives.map(move=>{
      const k=move.probe,t=data.spec.tests[k];
      const blocked=bits(state.mask).filter(id=>!data.matrix.probes[k].bands[id]);
      return <SurfaceButton key={k} surface="studioChoice" aria-pressed={index===k}
        aria-label={"Inspect test "+(k+1)} onClick={()=>select(k)}>
        <strong>T{k+1}</strong>
        <span>{describe(a,t.path)} at {reading(t.at,data.spec.timeUnit)}
          <small>{credit(t.cost)} · ± {reading(t.tolerance,t.unit)}</small></span>
        <span>{move.reason==="blocked"?"Unavailable":move.reason==="overlap"?"Full overlap":
          move.reason?"Unresolved":credit(move.worst!)}
          <small>{blocked.length?"Check "+blocked.map(i=>"M"+(i+1)).join(", "):k===state.node?.probe?"Recommended":move.reason?"No guarantee":"Worst case"}</small></span>
      </SurfaceButton>;
    })}
    {state.alternatives.length===0 && <p>No further tests are available.</p>}
  </div>;
}

export function Counterexample({data,state}:{data:Analysis;state:Position}) {
  const c=state.conflict;
  if(!c)return null;
  return <div className="st-block st-list">
    <h3>Why the decision is unresolved</h3>
    <p>{bits(c.states).length===1?names(c.states)+" has no valid action.":names(c.states)+" share no compatible action. Each available test can leave all of these models possible."}</p>
    <div>{c.reasons.map(v=>{
      const t=data.spec.tests[v.probe];
      return <div className="st-result" key={v.probe}><span>T{v.probe+1} · {t.path}</span>
        <span>{"blocked" in v?"Unavailable for "+names(v.blocked):precise(v.low)+" – "+precise(v.high)+" "+t.unit}</span></div>;
    })}</div>
  </div>;
}

export function CompareSignal({data,state,test,select,value}:{data:Analysis;state:Position;test:number;select:(k:number)=>void;value?:number}) {
  const {a}=useStudio();
  const t=data.spec.tests[test];
  if(!t)return null;
  const series=state.alternatives.map(({probe})=>{
    const item=data.spec.tests[probe];
    return {value:String(probe),label:"T"+(probe+1)+" · "+describe(a,item.path)+" at "+reading(item.at,data.spec.timeUnit)};
  });
  return <>
    {series.length>1 && <Menu label="Inspect test" options={series} choose={s=>select(Number(s))} value={String(test)}/>}
    {state.node?.probe!==undefined && test!==state.node.probe && <div className="st-strip">
      <small>Inspecting an alternative. Enter readings for T{state.node.probe+1} only.</small>
      <Action onClick={()=>select(state.node!.probe!)}>Show recommendation</Action>
    </div>}
    <Windows data={data} test={test} mask={state.mask} value={test===state.node?.probe?value:undefined}/>
    <small>Trial settings · {values(t.settings)}</small>
    {bits(state.mask).map(k=>{
      const s=data.signals[k][test];
      if(!s.reasons.length)return null;
      return <p key={k} data-state="hold">M{k+1} · {s.error??s.reasons.map(v=>issue[v]??v).join(", ")}</p>;
    })}
  </>;
}
