"use client";

import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import type { FailureAnalysis, Portfolio } from "@/domain/studio/failure/risk";
import { useStudio } from "./context";
import { Field, Menu, toggleList } from "./controls";
import { chance, type FaultRow } from "./fault-graph";

export type Assumption="As modeled"|"Failed"|"Working"|"Mitigated";
type Props={
  r:FailureAnalysis; pick:(id:string)=>void; active:FaultRow;
  assume:(key:string,state:Assumption)=>void; assumptions:Map<string,Assumption>;
};
export const scopeName=(path:string)=>path.replace(/\./g," / ") || "Whole system";

export function Inspector({r,active,pick,assume,assumptions}:Props) {
  const {a,scope,enter}=useStudio();
  const boundary=(v:string)=>enter(v,"Reliability");
  const c=r.causes.find(x=>x.key===active.key);
  const meta=a.faults?.nodes.get(active.id);
  const inputs=(active.inputs??[]).map(path=>r.tree.find(n=>n.id===path)!);
  return <div className="st-list" role="region" aria-label="Failure inspector">
    <Menu label="Inspect outcome or cause" choose={pick} value={active.id}
      options={[...r.tree].reverse().map(n=>({value:n.id,label:n.name+" · "+n.id}))}/>
    <div className="st-strip"><h3>{active.name}</h3><strong>{chance(active.p)}</strong></div>
    {meta?.note && <p>{meta.note}</p>}
    {c ? <>
      <small>{c.key} · {c.locations>1 ? "Shared across "+c.locations+" locations" : "One location"}</small>
      {toggleList((c.action?["As modeled","Failed","Working","Mitigated"]:["As modeled","Failed","Working"]) as Assumption[],
        assumptions.get(c.key)??"As modeled",v=>assume(c.key,v),"Condition a cause")}
      <div className="st-result"><div>Original probability</div><span>{chance(c.probability)}</span></div>
      {c.fixed===undefined && <>
        <div className="st-result"><div>Failure if present<small>Other causes unchanged</small></div>
          <span>{chance(Math.min(1,r.risk+(1-c.current)*c.importance))}</span></div>
        <div className="st-result"><div>Failure if prevented</div><span>{chance(Math.max(0,r.risk-c.removable))}</span></div>
        <div className="st-result"><div>Birnbaum importance<small>Difference between states</small></div>
          <span>{chance(c.importance)}</span></div>
      </>}
      {c.action && <p>{c.action.name} lowers this probability to {chance(c.action.probability)} at a cost of {c.action.cost} units.</p>}
      <details><summary>Locations in this boundary · {c.uses.length}</summary>
        {c.uses.map(k=><SurfaceButton key={k} surface="studioFailureRow" onClick={()=>pick(k)}>{scopeName(k)}</SurfaceButton>)}
      </details>
    </> : <>
      <p>{active.threshold===1?"Any input":active.threshold===inputs.length?"All inputs":active.threshold+" of "+inputs.length+" inputs"} required for this outcome.</p>
      <div>
        {inputs.map(n=><SurfaceButton key={n.id} surface="studioFailureRow" onClick={()=>pick(n.id)}>
          <span>{n.name}<small>{scopeName(n.scope)}</small></span><span>{chance(n.p)}</span>
        </SurfaceButton>)}
      </div>
    </>}
    {active.scope!==scope.path && <Action onClick={()=>boundary(active.scope)}>Open {a.scopes.get(active.scope)?.name}</Action>}
    {active.id!==r.root && <Action onClick={()=>pick(r.root)}>Inspect outcome</Action>}
  </div>;
}

export function CutSets({r,offset,setOffset,load}:{r:FailureAnalysis;offset:number;setOffset:(n:number)=>void;load:(keys:string[])=>void}) {
  const c=r.cuts;
  return <div className="st-block st-list">
    <h3>Minimal failure sets</h3>
    <p>Each set is sufficient to cause the outcome. Removing any one cause breaks that set. Sets can overlap, so their probabilities cannot be added.</p>
    {c.smallest===0 ? <p>The observed failures are already sufficient.</p>:c.smallest<0?<p>The working components prevent every modeled failure path.</p>:<>
      <div className="rf-sizes">
        {c.sizes.map(s=><span key={s.size}>{s.size} {s.size===1?"cause":"causes"} · <strong>{s.count}</strong></span>)}
      </div>
      <div>{c.rows.map(({keys,joint},i)=><SurfaceButton surface="studioFailureRow" key={i} onClick={()=>load(keys)}>
        <span>{keys.map(k=>r.causes.find(c=>c.key===k)!.name).join(" + ")}
          <small>{keys.join(" + ")}</small></span>
        <span>{chance(joint)}<small>Test set</small></span>
      </SurfaceButton>)}</div>
      <div className="st-actions">
        <Action disabled={!offset} onClick={()=>setOffset(Math.max(0,offset-12))}>Previous</Action>
        <small>{offset+1}–{offset+c.rows.length} of {c.total}</small>
        <Action disabled={!c.next} onClick={()=>setOffset(c.next!)}>Next</Action>
      </div>
    </>}
  </div>;
}
export function Importance({r,pick}:{r:FailureAnalysis;pick:(id:string)=>void}) {
  const ordered=[...r.causes].sort((a,b)=>b.removable-a.removable);
  return <div className="st-block st-list">
    <h3>Risk if a cause could be prevented</h3>
    <p>Ranked by the absolute drop in failure probability under current assumptions. Select a cause to compare both states.</p>
    <div className="rf-ranking">
      <div className="rf-line st-muted"><span>Cause</span><span>Probability</span><span>Reduction</span></div>
      {ordered.map(c=><SurfaceButton key={c.key} surface="studioFailureRow" onClick={()=>pick(c.uses[0])}>
        <span>{c.name}<small>{c.key}</small>
          <span className="rf-meter"><span style={{width:(100*c.removable/(ordered[0].removable||1))+"%"}} /></span>
        </span>
        <span>{chance(c.current)}</span>
        <span>{c.fixed===undefined?chance(c.removable):"Fixed"}</span>
      </SurfaceButton>)}
    </div>
  </div>;
}
type Pricing={r:FailureAnalysis;budget:string;amount:(value:string)=>void;preview:(plan:Portfolio)=>void};
export function Pricing({r,budget,amount,preview}:Pricing) {
  const plan=r.plan;
  return <div className="st-block st-list">
    <h3>Safeguards under budget</h3>
    <p>Test whole combinations, charging shared safeguards once. The budget is additional to the {r.spent} units already selected. Each row improves on every cheaper option tested.</p>
    <Field label="Additional budget" type="number" value={budget} min={0} max={1000000000} step="1" onChange={e=>amount(e.target.value)}/>
    {plan ? <>
      <div className="st-strip"><strong>{plan.tested.toLocaleString("en-US")} combinations tested</strong>
        <small>{plan.complete ? "Complete search" : "Partial search"}</small></div>
      {!plan.complete && <p role="alert">The search reached its work limit. Better combinations may exist. Narrow the scope or budget.</p>}
      <div className="rf-ranking">
        <div className="rf-line st-muted"><span>Changes</span><span>Cost</span><span>Failure</span></div>
        {plan.frontier.slice(-80).reverse().map(p=>
          <SurfaceButton key={p.cost} surface="studioFailureRow" disabled={!p.keys.length} onClick={()=>preview(p)}>
            <span>{p.keys.map(k=>r.causes.find(c=>c.key===k)?.action?.name).join(" + ")||"Current assumptions"}
              {!!p.keys.length && <small>{p.keys.join(", ")}</small>}</span>
            <span>{p.cost}</span><span>{chance(p.risk)}</span>
          </SurfaceButton>)}
      </div>
      {plan.frontier.length>80 && <small>Showing the 80 lowest-risk options. Export the report for all rows.</small>}
      {!!plan.best.keys.length && <Action primary onClick={()=>preview(plan.best)}>Preview lowest risk</Action>}
      {!plan.best.keys.length && <p>No tested change improved on the current assumptions.</p>}
    </> : <p>Enter a whole number between 0 and 1,000,000,000.</p>}
  </div>;
}
