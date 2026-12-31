"use client";

import { useRef, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import type { Explained } from "@/domain/studio/contributions/model";
import type { Plan } from "@/domain/studio/contributions/orders";
import { prettyUnit } from "@/domain/studio/evaluate";
import { useStudio } from "../context";
import { Menu } from "../controls";
import { Bar, format, Pager, Sample, signed, title, type Inspect, type Pair, type Row } from "./display";

function Contexts({r,plan,row,open}:{r:Explained;plan:Plan;row:Row;open:Inspect}) {
  const {a}=useStudio();
  const [start,go]=useState(0);
  const edges=plan.rows.find(x=>x.path===row.path)!.edges;
  const settings=r.quote.changes.filter(x=>x.path===row.path||x.path.startsWith(row.path+"."));
  return <>
    <div className="cc-caption"><h3>{title(a,row.path)}</h3><code>{row.path}</code></div>
    <dl><dt>Share</dt><dd>{signed(row.contribution)}</dd>
      <dt>First among siblings</dt><dd>{signed(row.alone)}</dd>
      <dt>Smallest effect</dt><dd>{signed(row.min)}</dd>
      <dt>Largest effect</dt><dd>{signed(row.max)}</dd></dl>
    {row.min<0&&row.max>0&&<p className="cc-warning">The sign changes with the other settings in place.</p>}
    <details><summary>{row.count===1?"Setting":row.count+" settings"}</summary>
      {settings.map(s=><p key={s.path}><code>{s.path}</code> {format(s.from)} → {format(s.to)} {prettyUnit(s.unit)}</p>)}
    </details>
    <h3>Before and after</h3>
    <p>Each pair changes only this {row.children?"system":"setting"}. Its weight is the fraction of orders with this starting point.</p>
    <div>
      {edges.slice(start,start+4).map(e=><div className="cc-edge" key={e.before}>
        <Sample r={r} at={e.before} open={open}/>
        <Sample r={r} at={e.after} open={open}/>
        <div><small>Weight {format(100*e.weight)}%</small><strong>{signed(r.cases[e.after].value-r.cases[e.before].value)}</strong></div>
      </div>)}
      <Pager start={start} total={edges.length} size={4} go={go}/>
    </div>
  </>;
}

function Joint({r,plan,p,open}:{r:Explained;plan:Plan;p:Pair;open:Inspect}){
  const {a}=useStudio();
  const entries=plan.pairs.find(x=>x.left===p.left&&x.right===p.right)!.links;
  const [index,choose]=useState(()=>entries.findIndex(v=>v.start===p.witness.start));
  const {start,left,right,both,weight}=entries[index];
  const value=(at:number)=>r.cases[at].value;
  const combined=value(both)-value(right)-(value(left)-value(start));
  return <>
    <div className="cc-caption"><h3>{title(a,p.left)} × {title(a,p.right)}</h3><code>{p.left} × {p.right}</code></div>
    <dl><dt>Interaction</dt><dd>{signed(p.value)}</dd>
      <dt>Smallest</dt><dd>{signed(p.min)}</dd><dt>Largest</dt><dd>{signed(p.max)}</dd></dl>
    <p>{p.min<0&&p.max>0?"The effect changes sign across starting points.":p.value<0?"Together they add less than the sum of separate effects.":p.value>0?"Together they add more than the sum of separate effects.":"No net interaction in this comparison."}</p>
    <Menu label="Starting point" value={String(index)} choose={s=>choose(Number(s))}
      options={entries.map((x,i)=>({value:String(i),label:"Case "+x.start+(x.start===p.witness.start?" · Largest magnitude":"")}))}/>
    <div>
      <Sample r={r} at={start} tag="Neither" open={open}/>
      <Sample r={r} at={left} tag={title(a,p.left)} open={open}/>
      <Sample r={r} at={right} tag={title(a,p.right)} open={open}/>
      <Sample r={r} at={both} tag="Both" open={open}/>
    </div>
    <dl><dt>Both − left − right + neither</dt><dd>{signed(combined)}</dd>
      <dt>Weight</dt><dd>{format(weight*100)}%</dd></dl>
    <p>The interaction averages these four-case differences over possible starting points. A higher-order effect can contribute to several pairs.</p>
  </>;
}

export function Division({r,plan,parent,enter,open,joint,focus,select}:{
  r:Explained;plan:Plan;parent:string;enter:(key:string)=>void;open:Inspect;joint:boolean;focus:string;select:(p:string)=>void;
}){
  const {a}=useStudio();
  const [pick,set]=useState(0);
  const detail=useRef<HTMLElement>(null);
  const summary=useRef<HTMLDivElement>(null);
  const inspect=()=>{
    const element=detail.current;
    if(!element||!summary.current||element.offsetLeft>summary.current.offsetLeft+2)return;
    element.focus({preventScroll:true});
    element.scrollIntoView({block:"start"});
  };
  const rows=r.result.rows.filter(t=>t.parent===parent);
  const pairs=r.result.pairs.filter(p=>p.parent===parent);
  const pair=pairs[pick]??pairs[0];
  const row=rows.find(v=>v.path===focus)??rows[0];
  const extent=joint?[...pairs.map(p=>p.value),...rows.map(x=>x.alone)]:rows.flatMap(x=>[x.min,x.max,x.contribution]);
  const lo=Math.min(0,...extent),hi=Math.max(0,...extent);
  const scale:[number,number]=[lo,hi];
  const result=parent?r.result.rows.find(t=>t.path===parent)!.contribution:r.result.delta;
  return <div className="cc-layout">
    <div ref={summary} tabIndex={-1}>
      <div className="cc-line cc-label"><span>{joint?"First effects":"Installed part"}</span><span className="cc-scale"><span>{format(lo)}</span><span>{format(hi)}</span></span><span>{joint?"First":"Share"}</span></div>
      {rows.map(v=><div className="cc-branch" key={v.path} data-picked={(!joint||pick<0||!pairs.length)&&row.path===v.path}>
        <SurfaceButton surface="contributionLine" aria-label={"Inspect "+v.path} aria-pressed={(!joint||pick<0||!pairs.length)&&row.path===v.path}
          onClick={()=>{select(v.path);if(joint)set(-1);inspect();}}>
          <span><strong>{title(a,v.path)}</strong><code>{v.path}</code></span>
          {joint?<Bar scale={scale} value={v.alone}/>:<Bar scale={scale} value={v.contribution} low={v.min} high={v.max}/>}
          <strong>{signed(joint?v.alone:v.contribution)}</strong>
        </SurfaceButton>
        {!!v.children&&<Action aria-label={"Open "+v.path} onClick={()=>enter(v.path)}>Open</Action>}
      </div>)}
      {joint&&<>
        <div className="cc-line cc-label"><span>Interactions</span><span/><span>Effect</span></div>
        {!pairs.length&&<p className="cc-issue">This level has only one change. There are no sibling pairs.</p>}
        {pairs.map((p,i)=><SurfaceButton key={p.left+" "+p.right} surface="contributionPair"
          aria-pressed={pick===i} aria-label={"Inspect "+p.left+" with "+p.right} onClick={()=>{set(i);inspect();}}>
          <span>{title(a,p.left)} × {title(a,p.right)}<code>{p.left} × {p.right}</code></span>
          <Bar value={p.value} scale={scale}/><strong>{signed(p.value)}</strong>
        </SurfaceButton>)}
      </>}
      <div className="cc-line cc-sum"><strong>{parent?title(a,parent):"Net change"}</strong><span>{prettyUnit(r.unit)}</span><strong>{signed(result)}</strong></div>
      <div className="cc-notes">
        <p>{joint?"First effects and interactions add to the change at this level. The shares already include these interactions.":"The bar shows the average effect across allowed orders. The line spans the smallest to largest effect. Open a system to divide its share."}</p>
        <p>{r.quote.spec.hierarchy==="nested"?"Changes in each system stay together.":"All settings can change in any order."} These are differences in the model under the chosen conditions.</p>
      </div>
    </div>
    <aside ref={detail} className="cc-notes" tabIndex={-1} aria-label="Selected effect">
      <Action className="cc-return" onClick={()=>{summary.current?.focus({preventScroll:true});summary.current?.scrollIntoView({block:"start"});}}>Back to effects</Action>
      {joint&&pair&&pick>=0?<Joint r={r} plan={plan} p={pair} open={open} key={pair.left+" "+pair.right}/>:
        <Contexts key={row.path} r={r} plan={plan} row={row} open={open}/>}
    </aside>
  </div>;
}
