"use client";

import { useMemo, useState } from "react";
import { SurfaceButton } from "@/components/ui/button";
import { Action } from "@/components/cloud/ui";
import { ArrowLeft, ArrowRight } from "@/components/ui/icon";
import type { Report, Side } from "@/domain/studio/interfaces/model";
import { pathTo, type Cause, type Witness } from "@/domain/studio/interfaces/compare";
import { signal, signals, type Concrete, type Belief } from "@/domain/studio/interfaces/machine";
import { Menu } from "../controls";

export const causes:Record<Cause,string>={
  refused:"Input can be refused", missing:"Missing event", unexpected:"New behavior",
  direction:"Reversed direction", readiness:"Availability changed",
};
export function event(r:Report,id:string) {
  if (signal(id)) return signals[id];
  return r.before.machine.ports.find((p) => p.id===id)?.name ?? r.after.machine.ports.find((p)=>p.id===id)?.name ?? id;
}
function label(r:Report,id:string) {
  const port=r.before.machine.ports.find((p)=>p.id===id&&p.role!=="private") ?? r.after.machine.ports.find((p)=>p.id===id);
  return signal(id)?"Observation":port?.role==="input"?"Input":"Reply";
}
export function headline(r:Report) {
  const x=r.result;
  if (x.status==="incomplete") return "Incomplete comparison";
  if (x.status==="refines") return x.relation==="peer"?"Peer checks passed":"Caller checks passed";
  return causes[x.failure.cause] + " · " + event(r,x.failure.event);
}
function state(side:Side, at:number) {
  const {regions}=side.graph.network, current=side.graph.nodes[at];
  const names=regions.map(({states,index})=>states[current.state[index]].name);
  return names.length<=2?names.join(" · "):"State " + (at+1);
}

type Part={at:number; move?: Concrete; cycle?:boolean};
type Row={title:string;detail:string;before:Part;after:Part;end?:boolean};
type Source=Witness["before"];
function timeline(r:Report,w:Witness) {
  if(r.result.status!=="differs") return [];
  const rows:Row[]=[];
  function lane(s:Source) {
    let at=0, i=0;
    const cursor=():Part=>({at});
    const next=()=>{
      const move=s.moves[i],cycle=i===s.cycleAt;
      if (move){at=move.to;i++;}
      return {at,move,cycle};
    };
    return {cursor,next,inside:()=>s.moves[i]?.private};
  }
  const l=lane(w.before), b=lane(w.after);
  rows.push({title:"Start",detail:"Initial state",before:l.cursor(),after:b.cursor()});
  const wait=()=>{
    while(l.inside() || b.inside()){
      const a=l.inside()?l.next():l.cursor(),c=b.inside()?b.next():b.cursor();
      rows.push({title:a.cycle||c.cycle?"Cycle starts":"Private",detail:"Internal step",before:a,after:c});
    }
  };
  for (const id of w.events) {
    wait();
    rows.push({title:event(r,id),detail:label(r,id),before:l.next(),after:b.next()});
  }
  const id=r.result.failure.event;
  if(id!=="#spin")wait();
  rows.push({title:event(r,id),detail:label(r,id),end:true,
    before:w.before.enabled&&!signal(id)?l.next():l.cursor(),
    after:w.after.enabled&&!signal(id)?b.next():b.cursor()});
  if(id==="#spin")wait();
  return rows;
}

function Marker({side,part,end,outcome}:{side:Side;part:Part;end?:boolean;outcome:Source}) {
  const {at,move}=part;
  return <span className="if-mark" data-step={move?.private?"hidden":move?"change":end?"test":"hold"}>
    <i aria-hidden/>
    <span>
      {move?.private&&<small>{side.machine.ports.find(p=>p.id===move.event)?.name??move.event}</small>}
      <strong>{state(side,at)}</strong>
      {end&&outcome.enabled!==null&&<small>{outcome.enabled?"Available here":"Unavailable here"} · {outcome.supported}/{outcome.total}</small>}
    </span>
  </span>;
}
function Vector({side,part}:{side:Side;part:Part}) {
  const {at,move}=part;
  const vector=side.graph.nodes[at].state;
  const old=side.graph.nodes[move?.from??at].state;
  return <div className="if-vector">
    <h3>{side.name} · state {at+1}</h3>
    {move&&<code>{move.event}</code>}
    {side.graph.network.regions.map((region,i)=><div key={i}><small>{region.path||"Root"}</small>
      <span>{vector[i]!==old[i]&&<>{region.states[old[i]].name} → </>}{region.states[vector[i]].name}</span></div>)}
  </div>;
}

export function Trace({report:r,w,inspect}:{report:Report;w:Witness;inspect:()=>void}) {
  const rows=useMemo(()=>timeline(r,w),[r,w]);
  const [index,focus]=useState(()=>Math.max(0,rows.findIndex((s)=>s.end)));
  const row=rows[index],start=Math.max(0,Math.min(rows.length-12,index-7)),end=Math.min(start+12,rows.length);
  if(!row || r.result.status!=="differs") return null;
  const fail=r.result.failure;
  const count=w.events.length;
  return <div>
    <div className="if-strip">
      <h3>Shortest difference</h3><span>{count? "After "+count+" shared "+(count===1?"event":"events"):"At the start"}</span>
      <Action onClick={inspect}>Inspect choices</Action>
    </div>
    <div className="if-track" aria-label="Compared paths">
      <div className="if-step if-head"><span>{r.before.name}</span><span>Event</span><span>{r.after.name}</span></div>
      {rows.slice(start,end).map((line,j)=>
        <SurfaceButton key={j+start} surface="interfaceStep" aria-pressed={index===start+j} data-end={!!line.end} onClick={()=>focus(start+j)}>
          <Marker side={r.before} part={line.before} outcome={w.before} end={line.end}/>
          <span className="if-middle"><strong>{line.title}</strong><small>{line.detail}</small></span>
          <Marker side={r.after} part={line.after} outcome={w.after} end={line.end}/>
        </SurfaceButton>)}
    </div>
    <div className="if-strip">
      <Action aria-label="Previous step" disabled={!index} onClick={()=>focus(index-1)}><ArrowLeft/></Action>
      <span>Step {index+1} of {rows.length}</span>
      <Action aria-label="Next step" disabled={index+1===rows.length} onClick={()=>focus(index+1)}><ArrowRight/></Action>
      {rows.length>12&&<><Action onClick={()=>focus(0)}>Start</Action><Action onClick={()=>focus(rows.findIndex(s=>s.end))}>Difference</Action></>}
    </div>
    <div className="if-details"><Vector side={r.before} part={row.before}/><Vector side={r.after} part={row.after}/></div>
    <div className="st-block"><p>{fail.cause==="direction"?"The two positions give control of this event to different participants.":
      fail.event==="#spin"?"A private cycle can continue forever even when another event is possible.":
      fail.cause==="refused"?"The reference accepts this input in every possible state. The candidate can refuse it.":
      "The two positions disagree about which events are possible or guaranteed."}</p>
      {fail.cause!=="direction"&&<p>Each fraction counts how many of the states reached after this public history allow the event. The paths above show one execution on each side.</p>}
      <code>{fail.event}</code>
    </div>
  </div>;
}

function Group({side,belief}:{side:Side;belief:Belief}) {
  const [index,set]=useState(0);
  const i=belief.states[index]??belief.states[0];
  return <div>
    {belief.states.length>1&&<div className="if-strip">
      <Action aria-label={"Previous state in "+side.name} disabled={!index} onClick={()=>set(index-1)}><ArrowLeft/></Action>
      <span>{index+1} of {belief.states.length}</span>
      <Action aria-label={"Next state in "+side.name} disabled={index+1===belief.states.length} onClick={()=>set(index+1)}><ArrowRight/></Action>
    </div>}
    <Vector side={side} part={{at:i}}/>
    {side.graph.nodes[i].out.map(s=>side.machine.ports[s.action].role==="private"&&
      <div key={s.action} className="if-local"><small>Private</small> {side.machine.ports[s.action].name} → {state(side,s.to)}</div>)}
  </div>;
}
function Count({belief,id}:{belief:Belief;id:string}) {
  const value=belief.offers.get(id);
  return <span data-present={!!value}>{value?.possible??0} / {belief.states.length}
    <small>{!value?"Absent":signal(id)?"Possible":value.required?"Always":"Sometimes"}</small></span>;
}

export function Walk({report:r}:{report:Report}) {
  const check=r.result;
  const [index,set]=useState(check.status==="differs"?check.failure.pair:0);
  const [offerPage,page]=useState(0);
  const pair=check.pairs[index];
  if(!pair)return <div className="st-block">No pair was fully explored.</div>;
  const ids=Array.from(new Set([...pair.before.offers.keys(),...pair.after.offers.keys()])).sort();
  const path=pathTo(check,index);
  function go(n:number){set(n);page(0);}
  const group=Math.floor(index/50)*50;
  return <div>
    <div className="if-strip">
      <h3>Observed states</h3><span>Pair {index+1} of {check.pairs.length}</span>
      <Action disabled={!index} onClick={()=>go(0)}>Initial</Action>
      <Action disabled={!pair.parent} onClick={()=>go(pair.parent!.pair)}>Parent</Action>
      <Action aria-label="Previous pair" disabled={!index} onClick={()=>go(index-1)}><ArrowLeft/></Action>
      <Action aria-label="Next pair" disabled={index+1===check.pairs.length} onClick={()=>go(index+1)}><ArrowRight/></Action>
    </div>
    {check.pairs.length>15&&<div className="if-pages">
      <Menu label="Pair range" value={String(group)} choose={v=>go(Number(v))}
        options={Array.from({length:Math.ceil(check.pairs.length/50)},(_,i)=>({value:String(i*50),label:(i*50+1)+"–"+Math.min(i*50+50,check.pairs.length)}))}/>
      <Menu label="Pair" value={String(index)} choose={v=>go(Number(v))}
        options={check.pairs.slice(group,group+50).map((p,i)=>({value:String(group+i),label:(group+i+1)+" · "+(p.parent?.event??"Start")}))}/>
    </div>}
    <div className="if-path"><small>Shortest public path</small>
      <span>{path.events.length ? path.events.slice(-10).map(id=>event(r,id)).join(" → ") : "Start"}</span>
      {path.events.length>10&&<details><summary>All {path.events.length} events</summary><code>{path.events.join(" → ")}</code></details>}
    </div>
    <div className="if-offers">
      <div className="if-line if-head"><span>Event</span><span>{r.before.name}</span><span>{r.after.name}</span><span>Next pair</span></div>
      {ids.slice(offerPage,offerPage+32).map(id=>{
        const next=pair.moves.get(id);
        const danger=check.status==="differs"&&check.failure.pair===index&&check.failure.event===id;
        return <div key={id} className="if-line" data-end={danger}>
          <span><strong>{event(r,id)}</strong><small>{label(r,id)} · {id}</small></span>
          <Count belief={pair.before} id={id}/><Count belief={pair.after} id={id}/>
          <span>{next===undefined?"—":<Action aria-label={"Follow "+id+" to pair "+(next+1)} onClick={()=>go(next)}>{next+1}<ArrowRight/></Action>}</span>
        </div>;
      })}
      {ids.length>32&&<div className="if-strip">
        <Action disabled={!offerPage} onClick={()=>page(offerPage-32)}>Previous events</Action>
        <Action disabled={offerPage+32>=ids.length} onClick={()=>page(offerPage+32)}>More events</Action>
      </div>}
    </div>
    <div className="if-details" key={index}><Group side={r.before} belief={pair.before}/><Group side={r.after} belief={pair.after}/></div>
    <div className="st-block"><p>Each count covers the concrete states reached by the same public history, including any private steps.
      {" "}{check.status==="refines"?"Follow a shared event to see its destination.":"The search stops at the first difference or limit. Only explored pairs have links."}</p></div>
  </div>;
}
