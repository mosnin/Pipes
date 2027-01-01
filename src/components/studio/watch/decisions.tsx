"use client";
import { useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import type { Report } from "@/domain/studio/watch/report";
import type { Result } from "@/domain/studio/watch/check";
import { safeChoice,refutation } from "@/domain/studio/watch/solve";
import { Menu } from "../controls";
import { Pager } from "./design";

const reasons={
  forbidden:"A forbidden state is possible.",
  terminal:"One execution ends outside the checkpoint.",
  stalled:"A possible state has no next event.",
  conflict:"No command works in all these states. Waiting would strand at least one of them."
};
type Known=Exclude<Result,{status:"unknown"}>;

function history(x:Known,i:number){
  const chain:number[]=[i];
  for(let v=x.arena.nodes[i].via;v;v=x.arena.nodes[v.from].via)chain.push(v.from);
  return chain.reverse();
}
export function Decisions({report:r,x}:{report:Report;x:Known}){
  const {p}=r,{partition:t,arena:a}=x;
  const [at,go]=useState(0);
  const n=a.nodes[at],range=Math.floor(at/50)*50;
  const [cmd,set]=useState(Math.max(0,t.pick[0]));
  const [page,more]=useState(Math.floor(Math.max(0,t.pick[0])/6)*6);
  const [first,show]=useState(0);
  const [side,slide]=useState(0);
  function jump(i:number){
    const c=Math.max(0,t.pick[i]);go(i);set(c);more(Math.floor(c/6)*6);show(0);slide(0);
  }
  const trail=history(x,at);
  const choice=n.choices[cmd];
  const key=choice&&refutation(t,at,choice,!n.pending.length);
  const waiting=new Set(n.pending);
  const ok=t.rank[at]>=0;
  return <div className="wt-columns">
    <div>
      <div className="wt-row">
        <h3>Position {at+1} of {a.nodes.length}</h3>
        <small>{n.possible.length} possible · {n.pending.length} awaiting checkpoint</small>
        <Action disabled={at===0} onClick={()=>jump(0)}>Start</Action>
        <Action disabled={!n.via} onClick={()=>jump(n.via!.from)}>Parent</Action>
        {a.nodes.length>50&&<Menu label="Position range" value={String(range)} choose={v=>jump(+v)}
          options={Array.from({length:Math.ceil(a.nodes.length/50)},(_,i)=>({value:String(i*50),label:i*50+1+"–"+Math.min(i*50+50,a.nodes.length)}))}/>}
        <Menu label="Decision position" value={String(at)} choose={v=>jump(+v)} options={a.nodes.slice(range,range+50).map((z,j)=>({
          value:String(range+j),label:"P"+(range+j+1)+" · "+(t.rank[range+j]>=0?"Return":"Loss")
        }))}/>
      </div>
      <div className="st-block st-list">
        <strong data-result={ok?"ready":"impossible"}>{ok?"Return guaranteed":"Losing position"}</strong>
        <p>{n.reason?reasons[n.reason]:ok?(n.pending.length?
          "The chosen command moves every outcome closer to clearing this round.":"All possible executions have visited this round. A new round begins with the next event."):
          "Every command has a possible reply that defeats progress. Follow a refuting reply to see why."}</p>
        <div className="wt-path">
          {trail.length>10&&<small>…</small>}
          {trail.slice(-10).map(k=><Action key={k} disabled={k===at} onClick={()=>jump(k)}>P{k+1}</Action>)}
        </div>
      </div>
      <div className="wt-row"><h3>Possible machine states</h3><small>Visible to the reviewer</small></div>
      {n.possible.slice(side,side+8).map(i=>{
        const s=p.positions[i];
        const commands=s.out.map(e=>p.actions[e.action]).filter(e=>!e.external);
        return <div className="wt-concrete" key={i}>
          <span><strong>S{i+1}</strong><small>{s.unsafe?"Forbidden":waiting.has(i)?"Waiting":s.goal?"Checkpoint":"Visited"}</small></span>
          <span>
            <code>{p.values[i].slice(0,6).join(" · ")}{p.fields.length>6?" …":""}</code>
            <small>{s.terminal?"Terminal":commands.length?"Available · "+commands.slice(0,4).map(o=>o.id).join(", ")+(commands.length>4?" …":""):"No local commands"}</small>
            <details><summary>All fields and events</summary>
              {p.fields.map((f,j)=><p key={f}>{f||"Root"} · {p.values[i][j]}</p>)}
              {s.out.map(e=><p key={e.action}>{p.actions[e.action].external?"Outside":"Local"} · {p.actions[e.action].id} → S{e.to+1}</p>)}
            </details>
          </span>
        </div>;
      })}
      <Pager label="machine states" start={side} go={slide} total={n.possible.length} size={8}/>
    </div>
    <div>
      <div className="wt-row"><h3>Common commands</h3><small>{n.choices.length}</small></div>
      {n.choices.slice(page,page+6).map((c,k)=><SurfaceButton surface="watchChoice" key={k} aria-pressed={page+k===cmd}
        onClick={()=>{set(page+k);show(0);}}>
        <span><strong>{c.command===null?"Wait for input":p.actions[c.command].id}</strong>
          <small>{page+k===t.pick[at]?"Selected by policy":!ok?"Can lose":safeChoice(t,at,c)?"Preserves rank condition":"Outside policy"}</small></span>
        <span>{c.branches.length}</span>
      </SurfaceButton>)}
      <Pager label="commands" total={n.choices.length} start={page} go={more} size={6}/>
      {choice&&<>
        <div className="wt-row"><h3>Possible readings</h3></div>
        {choice.branches.slice(first,first+6).map(b=>{
          const v=a.readings[b.reading];
          return <SurfaceButton surface="watchChoice" key={b.reading} onClick={()=>jump(b.to)}>
            <span><strong>{v.event}</strong><small>{v.values.join(" · ")}</small>
              <small>{b===key?"Refuting reply":t.rank[b.to]<0?"Losing position":"Return possible"}</small></span>
            <span>→ P{b.to+1}</span>
          </SurfaceButton>;
        })}
        <Pager label="replies" total={choice.branches.length} start={first} go={show} size={6}/>
      </>}
      <div className="st-block st-list">
        <p>Each position collects states with the same observation history and tracks who still needs a visit. A parent link shows one shortest route to it.</p>
        {ok?<p>Return rank {t.rank[at]}. At rank zero the next round starts.</p>:
          <p>Elimination round {t.loss[at]}. Round zero is a direct fault or conflicting command requirement.</p>}
      </div>
    </div>
  </div>;
}
