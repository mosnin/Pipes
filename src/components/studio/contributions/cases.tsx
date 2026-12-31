"use client";

import { useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import type { Explained } from "@/domain/studio/contributions/model";
import { prettyUnit } from "@/domain/studio/evaluate";
import { Menu } from "../controls";
import { active, format, label, Pager, type Inspect } from "./display";

const size=10;

export function Cases({r,index,open,back}:{r:Explained;index:number;open:Inspect;back?:()=>void}) {
  const missed=(i:number)=>!!(r.cases[i].flags.criteria||r.cases[i].flags.missed);
  const [start,go]=useState(()=>Math.floor(index/size)*size);
  const [only,filter]=useState("all");
  const [path,pick]=useState("");
  const settings=r.quote.changes;
  const flag=settings.findIndex(t=>t.path===path);
  const cases=r.cases.flatMap((c,i)=>{
    if(only==="missed"&&!missed(i)||only==="met"&&missed(i))return [];
    if(flag>=0&&!(BigInt("0x"+c.mask)&(1n<<BigInt(flag))))return [];
    return [i];
  });
  const at=cases.includes(index)?index:cases[0];
  const item=r.cases[at];
  const changes=item?active(r,at):[];
  const jump=(offset:number)=>{go(offset);open(cases[offset]);};
  return <div className="cc-layout">
    <div>
      <div className="cc-controls">
        <Menu label="Checks" value={only} choose={v=>{filter(v);go(0);open(0);}}
          options={[{value:"all",label:"All cases"},{value:"missed",label:"Misses"},{value:"met",label:"No misses"}]}/>
        <Menu label="Changed setting" value={path} choose={v=>{pick(v);go(0);open(0);}}
          options={[{value:"",label:"Any"},...settings.map(c=>c.path)]}/>
      </div>
      <div className="cc-case cc-label"><span>Case</span><span>Changes</span><span>Result</span><span>Checks</span></div>
      {cases.slice(start,start+size).map(i=><SurfaceButton surface="contributionCase" aria-label={"Case "+i} key={i}
        onClick={()=>open(i)} aria-pressed={i===at}>
        <span>{label(r,i)}</span><span>{active(r,i).length}</span>
        <strong>{format(r.cases[i].value)}</strong><span className={missed(i)?"cc-warning":""}>{missed(i)?"Miss":"—"}</span>
      </SurfaceButton>)}
      {!cases.length&&<p className="cc-issue">No cases match.</p>}
      <Pager start={start} total={cases.length} size={size} go={jump}/>
    </div>
    <aside className="cc-notes">
      {back&&<Action onClick={back}>Back to breakdown</Action>}
      {item&&<>
        <h3>{label(r,at)} · {format(item.value)} {prettyUnit(r.unit)}</h3>
        <dl><dt>Original step</dt><dd>{format(item.coarse)}</dd>
          <dt>Half step</dt><dd>{format(item.value)}</dd>
          <dt>Largest drift</dt><dd>{format(item.drift*100)}%</dd>
          <dt>Criteria missed</dt><dd>{item.flags.criteria}</dd>
          <dt>Event issues</dt><dd>{item.flags.missed}</dd></dl>
        <h3>Changes in this case</h3>
        {!changes.length?<p>All settings use their current values.</p>:changes.map(c=><p key={c.path}>
          <code>{c.path}</code>{format(c.from)} → {format(c.to)} {prettyUnit(c.unit)}
        </p>)}
      </>}
    </aside>
  </div>;
}
