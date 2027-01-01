"use client";

import {useRef,useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {Action} from "@/components/cloud/ui";
import type {Node,Policy} from "@/domain/studio/adaptive/search";
import type {Sensor,Cell} from "@/domain/studio/adaptive/partition";
import type {Q} from "@/domain/studio/invariance/fraction";
import {fraction,unit} from "../invariance/display";

export function sensorName(s:Sensor){
  const terms=s.path.split(".");
  return terms.length>1?terms.slice(-2,-1)[0]+" / "+s.name:s.name;
}
export function testLabel(p:Policy,n:Node,exact:boolean){
  if(n.test){
    const s=p.sensors[n.test.i];
    return sensorName(s)+" ≤ "+fraction(s.cuts[n.test.k],exact);
  }
  return p.setting.name+" "+fraction(n.cell.command!,exact);
}
function bounds(q:Cell,exact:boolean){
  const labels=(v:string[])=>v.length?v.join(" · "):"Setting limit";
  return <section>
    <div className="st-strip"><h3>Binding limits</h3></div>
    <div className="iv-cell"><span>At least<strong>{fraction(q.lo,exact)}</strong></span><span>{labels(q.lower)}</span></div>
    <div className="iv-cell"><span>At most<strong>{fraction(q.hi,exact)}</strong></span><span>{labels(q.upper)}</span></div>
    {q.contradictions.length>0&&<p className="iv-warning">No value satisfies {q.contradictions.join(" · ")}.</p>}
  </section>;
}
export function Window({p,cell,exact}:{p:Policy;cell:Cell;exact:boolean}){
  const f=(q:Q)=>fraction(q,exact);
  return <>
    <section>
      <div className="st-strip"><h3>{p.setting.name} {unit(p.setting.unit)}</h3><small>{p.setting.path}</small></div>
      <div className="iv-cell"><span>Actuator tolerance</span><span>±{f(p.tolerance)}</span></div>
      <div className="iv-cell" data-bad={!cell.possible}><span>Command range</span><strong>{cell.possible?f(cell.min)+" – "+f(cell.max):"No overlap"}</strong></div>
      {cell.command&&<>
        <div className="iv-cell"><span>Midpoint</span><strong title={String(cell.command)}>{f(cell.command)}</strong></div>
        <div className="iv-cell"><span>Remaining margin</span><span>{f(cell.room.minus(p.tolerance))}</span></div>
      </>}
    </section>
    {bounds(cell,exact)}
  </>;
}
function where(p:Policy,n:Node,exact:boolean){
  return n.ranges.map((range,i)=>{
    const [l,h]=n.bands[i],s=p.sensors[i],f=(q:Q)=>fraction(q,exact);
    const text=[l>=0?"> "+f(s.cuts[l]):"",h<s.cuts.length?"≤ "+f(s.cuts[h]):""].filter(Boolean).join(" and ");
    return <div className="iv-cell" key={s.path}>
      <span title={s.path}>{sensorName(s)}<small>{text?"Read "+text:"No test"}</small></span>
      <span>{f(range.lo)} – {f(range.hi)} {unit(s.unit)}<small>Radius {f(s.radius)}</small></span>
    </div>;
  });
}
function comparison(p:Policy,exact:boolean){
  const f=(x:Q)=>fraction(x,exact);
  const {lo,hi,contradictions,min,max,possible}=p.fixed;
  if(possible)return "One command covers the full range, so no sensor is required.";
  if(contradictions.length)return "At least one constraint fails for every fixed setting.";
  if(lo.cmp(hi)>0)return "A fixed setting would have to be at least "+f(lo)+" and at most "+f(hi)+".";
  return "After actuator tolerance, the minimum "+f(min)+" exceeds the maximum "+f(max)+".";
}
export function Tree({p,exact,edit,tryRead}:{p:Policy;exact:boolean;edit:()=>void;tryRead:()=>void}){
  const [id,pick]=useState(()=>p.nodes.find(n=>n.cell.command&&n.cell.room.minus(p.tolerance).cmp(p.margin!)===0)?.id??"r");
  const layout=useRef<HTMLDivElement>(null);
  const active=p.nodes.find(n=>n.id===id)??p.nodes[0];
  const focus=(target:string)=>{
    const l=layout.current;
    if(!l||l.clientWidth>775)return;
    const item=l.querySelector<HTMLElement>(target);
    item?.focus({preventScroll:true});
    item?.scrollIntoView({block:"start"});
  };
  if(!active){
    const q=p.obstruction;
    return <div className="iv-layout">
      <section>
        <div className="st-strip"><h3>No covering policy</h3><Action onClick={edit}>Change assumptions</Action></div>
        <p className="iv-note">{comparison(p,exact)} Every tree within the supplied depth, thresholds and error bounds leaves a conflict.</p>
        {q&&<>
          <div className="st-strip"><h3>One unresolved region</h3><small>{q.reason==="depth"?"Depth exhausted":"No useful split"}</small></div>
          {where(p,{...q,id:"",cost:0},exact)}
        </>}
        <p className="iv-note">This result applies to the tested family. Test a different threshold, a faster refresh or an additional instrument. Keep physical limits tied to their source.</p>
      </section>
      <aside className="iv-side"><Window p={p} cell={q?.cell??p.fixed} exact={exact}/></aside>
    </div>;
  }
  const f=(q:Q)=>fraction(q,exact);
  const byId=new Map(p.nodes.map(n=>[n.id,n]));
  const unitText=unit(p.setting.unit);
  const row=(n:Node)=>{
    const parent=byId.get(n.id.slice(0,-1));
    const split=parent?.test;
    const level=n.id.length-1;
    const test=n.test;
    const s=test?p.sensors[test.i]:undefined;
    const cut=split?p.sensors[split.i].cuts[split.k]:undefined;
    const incoming=cut?(n.id.endsWith("0")?"≤ ":"> ")+f(cut):"Start";
    const label=s&&test?sensorName(s):p.setting.name;
    const value=s&&test?"≤ "+f(s.cuts[test.k]):f(n.cell.command!);
    return <SurfaceButton key={n.id} surface="studioPolicyRow" type="button" aria-pressed={n===active}
      aria-label={"Inspect "+n.id+" "+testLabel(p,n,exact)} data-leaf={!test}
      onClick={()=>{pick(n.id);requestAnimationFrame(()=>focus(".ac-detail"));}}>
      <span className="ac-cond">{incoming}</span>
      <span className="ac-draw">
        <span className="ac-lines" aria-hidden="true">
          {Array.from({length:level},(_,i)=><i key={i} data-last={i===level-1} data-connect={n.id[i+1]==="0"}/>)}
        </span>
        <span className="ac-name"><strong title={s?.path??p.setting.path}>{label}</strong><small>{test?test.cost?"Read · +"+test.cost:"Reuse reading":unitText?"Set "+unitText:"Command"}</small></span>
      </span>
      <span title={test?undefined:String(n.cell.command)}>{value}</span>
      <span>{n.cost}</span>
    </SurfaceButton>;
  };
  return <div className="iv-layout" ref={layout}>
    <section>
      <div className="st-strip"><h3>Decision tree</h3>{p.depth>0&&<Action onClick={tryRead}>Test readings</Action>}</div>
      <div className="ac-cols"><span>Branch</span><span>Measurement or setting</span><span>Value</span><span>Cost</span></div>
      {p.nodes.map(row)}
      <p className="iv-note">{comparison(p,exact)}{p.depth>0?" Each measurement is paid for once. Cost is cumulative on entry.":""}</p>
      <details><summary>Search and assumptions</summary>
        <p className="iv-note">{p.work.boxes} distinct regions · {p.work.corners} local corners · {p.work.operations} operations. First minimize the worst cost of the readings, then the number of terminal decisions.</p>
        <p className="iv-note">Each decision must hold over the entire declared state range. A reading covers its error plus drift for {f(p.horizon)} {p.timeUnit}. Refresh before that time. The model assumes instantaneous switching and independent bounds. Confirm dynamics and timing before use.</p>
      </details>
    </section>
    <aside className="iv-side ac-detail" tabIndex={-1} aria-label="Selected branch">
      <div className="iv-return"><Action onClick={()=>focus(".ac-branch[aria-pressed=true]")}>Back to tree</Action></div>
      <div className="st-strip"><h3>{active.test?"Before the test":"Selected decision"}</h3><small>{active.id}</small></div>
      {p.sensors.length>0&&<section>
        <div className="iv-caption">Possible true inputs</div>
        {where(p,active,exact)}
      </section>}
      <Window p={p} cell={active.cell} exact={exact}/>
    </aside>
  </div>;
}
