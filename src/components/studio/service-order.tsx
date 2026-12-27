"use client";

import { useMemo, useRef } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Dismiss } from "@/components/ui/icon";
import { matches, type Rule } from "@/domain/studio/protocol";
import { dueAt, serviceBounds, type Policy } from "@/domain/studio/service-cycle";
import type { ProgressPath } from "@/domain/studio/progress";
import type { Exploration } from "@/domain/studio/states";
import type { Rotation } from "@/domain/studio/rotation";
import { useSize } from "./context";
import { Menu } from "./controls";

export function bySite(goals:string[]) {
  const groups=new Map<string,string[]>();
  for(const goal of goals) {
    const site=goal.split(".")[0];
    const group=groups.get(site) ?? [];
    group.push(goal);
    groups.set(site,group);
  }
  return [...groups.values()];
}
export function interleave(goals:string[]) {
  const groups=bySite(goals);
  return goals.flatMap((_,i)=>groups.flatMap(group=>group.slice(i,i+1)));
}

type Editor={order:string[];change:(order:string[])=>void;choices:Rule[]};
export function CycleEditor({order,change,choices}:Editor) {
  const available=choices.filter(r=>!order.includes(r.id));
  const sites=bySite(order), swap=(i:number,j:number)=>{
    const next=[...order];
    [next[i],next[j]]=[next[j],next[i]];
    change(next);
  };
  return <div className="st-block st-list pr-editor">
    <div className="st-strip">
      <h3>Service order · {order.length} / 16</h3>
      {sites.length>1 && sites.some(s=>s.length>1) && <div className="st-actions">
        <Action onClick={()=>change(sites.flat())}>Group by system</Action>
        <Action onClick={()=>change(interleave(order))}>Interleave systems</Action>
      </div>}
    </div>
    <p>Each step checks the next condition. All conditions holding together complete a round. Changing the order reruns the checks.</p>
    <ol>
      {order.map((id,i)=><li key={id}>
        <span>{i+1}</span><strong>{id}</strong>
        <div className="st-actions">
          <Action disabled={!i} aria-label={"Move "+id+" earlier"} onClick={()=>swap(i,i-1)}><ArrowUp/></Action>
          <Action disabled={i+1===order.length} aria-label={"Move "+id+" later"} onClick={()=>swap(i,i+1)}><ArrowDown/></Action>
          <Action disabled={order.length<=2} aria-label={"Remove "+id} onClick={()=>change(order.filter(x=>x!==id))}><Dismiss/></Action>
        </div>
      </li>)}
    </ol>
    {!!available.length && order.length<16 && <Menu label="Add checkpoint" value="" placeholder="Select a condition"
      options={available.map(r=>({value:r.id,label:r.id+" · "+r.name}))} choose={id=>change([...order,id])}/>}
  </div>;
}

type Strip={g:Exploration;cycle:Rotation;p?:Policy;path:ProgressPath;cursor:number;seek:(at:number)=>void;
  recipient?:string;select:(id?:string)=>void};
export function ServiceTimeline({g,cycle,p,path,cursor,seek,recipient,select}:Strip) {
  const ref=useRef<HTMLDivElement>(null);
  const {w}=useSize(ref);
  const compact=w<560;
  const leaf=cycle.goals[0].id.split(".").at(-1);
  const common=compact && cycle.goals.every(r=>r.id.endsWith("."+leaf));
  const bounds=useMemo(()=>p && serviceBounds(g,p,cycle),[g,p,cycle]);
  const count=Math.min(path.moves.length+1,Math.max(3,Math.min(32,Math.floor((w-(compact?130:314))/(compact?25:28)))));
  const first=Math.min(path.moves.length+1-count,Math.max(0,cursor-Math.floor(count/2)));
  const steps=Array.from({length:count},(_,i)=>{
    const at=first+i,edge=path.moves[at-1],node=edge?.to ?? path.start;
    const state=g.nodes[node].state,turn=dueAt(cycle,state);
    const text=(edge?g.network.actions[edge.action].id:"Start")+" · S"+node;
    return {at,node,state,turn,text};
  });
  const current=steps[cursor-first];
  const rate=(i:number)=>{
    const b=bounds?.[i];
    return b?.complete ? [b.first!,b.returnWithin ?? "End"] : ["–","–"];
  };
  const style={gridTemplateColumns:"repeat("+count+",minmax(0,1fr))"};
  return <section className="st-block pr-service" aria-label="Service timeline" ref={ref}>
    <div className="st-strip">
      <h3>{recipient ? "Longest gap · "+recipient : "Service timeline"}</h3>
      <div className="st-actions">
        {recipient && <Action onClick={()=>select()}>Full cycle</Action>}
        <Action disabled={!cursor} aria-label="Previous event" onClick={()=>seek(cursor-1)}><ArrowLeft/></Action>
        <span>{cursor} / {path.moves.length}</span>
        <Action disabled={cursor===path.moves.length} aria-label="Next event" onClick={()=>seek(cursor+1)}><ArrowRight/></Action>
      </div>
    </div>
    <div className="pr-grid pr-labels">
      <div>{compact ? common ? leaf+" · First / Gap" : "Goal · First / Gap" : "Goal"}</div>
      {!compact && <><div>First</div><div>Gap</div></>}
      <div className="pr-ticks" style={style}>
        {steps.map(({at,text})=><SurfaceButton key={at} surface="studioTransition" aria-pressed={at===cursor}
          aria-label={"Event "+at+" · "+text} onClick={()=>seek(at)} title={text}>{at}</SurfaceButton>)}
      </div>
    </div>
    {cycle.goals.map((rule,i)=>{
      const [initial,gap]=rate(i);
      const bound=bounds?.[i];
      const disabled=!bound?.complete || !bound.returnWithin;
      const predicate=rule.when.map(c=>{
        const r=g.network.regions[c.region];
        return (r.path||"root")+(c.not?" ≠ ":" = ")+r.states[c.state].id;
      }).join(" and ");
      const description=rule.id+" · "+predicate+" · First "+initial+" · Gap "+gap;
      return <div key={rule.id} className="pr-grid" data-picked={recipient===rule.id}>
        <SurfaceButton surface="studioService" aria-pressed={recipient===rule.id}
          disabled={disabled} title={description} aria-label={"Trace longest gap for "+rule.id} onClick={()=>select(rule.id)}>
          <span>{i+1}</span><span>{(common ? rule.id.slice(0,rule.id.lastIndexOf(".")) : rule.id).split(".").map((part,j)=>
            <span key={j}>{j>0 && <>.<wbr/></>}{part}</span>)}{compact && <small>{initial} / {gap}</small>}</span>
        </SurfaceButton>
        {!compact && <><span>{initial}</span><span>{gap}</span></>}
        <div className="pr-ticks" style={style}>
          {steps.map(({at,turn,state,text})=>{
            const hit=matches(state,rule.when),due=turn.due===rule.id;
            const label=text+(hit?" · Condition holds":"")+(due?" · Due":"");
            return <SurfaceButton surface="studioTransition" key={at} tabIndex={-1} aria-label={rule.id+" · "+label}
              data-due={due} data-hit={hit} data-cursor={cursor===at} onClick={()=>seek(at)} title={label}><i/></SurfaceButton>;
          })}
        </div>
        {recipient===rule.id && <small className="pr-condition">{predicate}</small>}
      </div>;
    })}
    <div className="pr-current">
      <strong>{current.text}</strong>
      <span>{current.turn.round?"Round complete · Next ":"Due "}{current.turn.due}</span>
    </div>
    <div className="pr-key"><span>Events from start</span><span>Due next</span><span>Condition holds</span>
      <span>{first}–{first+count-1} of {path.moves.length}</span></div>
    <small>{bounds ? "First and gap are worst-case event counts across all allowed paths. Select a goal to trace its longest gap." :
      "This path shows how a condition can be missed. No service bound is certified."}</small>
  </section>;
}
