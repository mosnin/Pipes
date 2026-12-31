import { Input } from "@/components/ui/input";
import {useMemo,useRef,useState} from "react";
import {Action} from "@/components/cloud/ui";
import {record} from "@/domain/studio/modes/compile";
import type {Assembly} from "@/domain/studio/assemble";
import {prettyUnit} from "@/domain/studio/evaluate";
import {analyze,available,exportPlan,initial,lookup,type Plan,type Spec} from "@/domain/studio/wiring/contingency";
import type {Proof} from "@/domain/studio/wiring/record";
import {startupProof} from "@/domain/studio/wiring/startup-lean";
import {message,reading,useStudio} from "../context";
import {Field,Menu,saveFile} from "../controls";
import {count} from "./format";

type Props={a:Assembly;p:Proof;active:boolean;busy:boolean;editable:boolean;choose:(rank:number)=>void;
  preset?:Spec;replay?:string;rotate?:()=>void};
type Editing=ReturnType<typeof form>;

function form(p:Proof,settings:Spec){
  return {budget:String(settings.budget),layouts:settings.layouts,priority:settings.priority,
    inputs:available(p.request).map(path=>{
      const s=settings.signals.find(v=>v.path===path);
      return {path,enabled:!!s,cost:String(s?.cost??1),tolerance:String(s?.tolerance??0)};
    })};
}
function number(v:string){
  return v.trim()!==""?Number(v):NaN;
}
function settings(d:Editing):Spec{
  return {layouts:d.layouts,budget:number(d.budget),priority:d.priority,
    signals:d.inputs.filter(v=>v.enabled).map(({path,cost,tolerance})=>({path,cost:number(cost),tolerance:number(tolerance)}))};
}
function label(i:number){return i===0?"Nominal":"Load "+i;}
function unit(a:Assembly,path:string){
  const part=a.variables.get(path)?.part;
  return part&&"unit" in part?prettyUnit(part.unit):"";
}
function goal(p:Proof,x:number){
  const d=p.request.objective?.direction;
  return d?reading(d==="max"?-x:x,p.candidates.find(v=>v.runs.length)?.runs[0].normal.unit):"Pass";
}

function Settings({d,set,a,p,disabled,show}:{d:Editing;set:(value:Editing)=>void;a:Assembly;p:Proof;disabled:boolean;show:()=>void}){
  const active=d.inputs.filter(s=>s.enabled).length;
  function update(i:number,x:Partial<Editing["inputs"][number]>){
    set({...d,inputs:d.inputs.map((item,j)=>i===j?{...item,...x}:item)});
  }
  return <div className="fp-settings st-block" tabIndex={-1}>
    <div className="pg-line"><h3>Limits</h3><Action disabled={disabled} onClick={()=>set(form(p,initial(p.request)))}>Reset</Action></div>
    <div className="fp-fields">
      <Menu label="Max layouts" value={String(d.layouts)} options={["1","2","3","4","5","6"]} disabled={disabled}
        choose={n=>set({...d,layouts:Number(n)})}/>
      <Field label="Reading budget" value={d.budget} type="number" step="1" min="0" max={12e9}
        disabled={disabled} onChange={e=>set({...d,budget:e.target.value})}/>
    </div>
    {p.request.objective&&<Menu label="Priority" value={d.priority} disabled={disabled}
      options={[{value:"fewest",label:"Fewest layouts first"},{value:"performance",label:"Best worst case first"}]}
      choose={v=>set({...d,priority:v==="fewest"?"fewest":"performance"})}/>}
    <div className="pg-line"><h3>Available readings</h3><small>{active} / 12</small></div>
    {!d.inputs.length?<p>Configure additional loads to compare changing conditions.</p>:<>
      <small>Enable only signals measured before startup. Set a cost per reading and its maximum error in the units shown.</small>
      <div className="fp-signals">
        <div><small>Signal</small><small>Cost</small><small>± Error</small></div>
        {d.inputs.map(({path,enabled,cost,tolerance},i)=><div key={path}>
          <label><Input density="compact" type="checkbox" checked={enabled} disabled={disabled||!enabled&&active>=12}
            aria-label={"Use "+path} onChange={e=>update(i,{enabled:e.target.checked})}/><span>{path}<small>{unit(a,path)}</small></span></label>
          <Input density="compact" type="number" step="1" min="0" max={1e9} disabled={!enabled||disabled} aria-label={"Cost of "+path}
            value={cost} onChange={e=>update(i,{cost:e.target.value})}/>
          <Input density="compact" type="number" step="any" min="0" disabled={!enabled||disabled} aria-label={"Error of "+path}
            value={tolerance} onChange={e=>update(i,{tolerance:e.target.value})}/>
        </div>)}
      </div>
    </>}
    <div className="fp-jump"><Action onClick={show}>Show results</Action></div>
  </div>;
}

function limits(x:Plan){
  const {result:r,settings:s}=x;
  const budget=r.levels[Math.min(s.layouts,x.counts.length)-1].lowestCost;
  if(r.status==="uncovered")return [label(r.witness[0])+" has no passing layout","Check the constraints and both simulation steps for this load."];
  if(r.status==="ambiguous")return ["Readings overlap",r.witness.map(label).join(" and ")+
    " need different layouts. Overlapping readings tie their decisions together. Add a signal or reduce uncertainty."];
  if(r.status==="layouts")return ["Too few layouts","At least "+r.least+" are needed. "+
    (r.withinBudget?"At this budget allow "+r.withinBudget+".":"The lowest possible reading cost is "+r.cheapest+".")];
  if(r.status==="budget")return ["Over budget","Reading cost starts at "+budget+" under this layout limit."+
    (r.withinBudget?" Allow "+r.withinBudget+" layouts to stay within budget.":"")];
  const choice=r.chosen!;
  return [choice.use.length===1?"One fixed layout":choice.use.length+" startup layouts",
    (x.required.length?x.required.join(" + ")+" · cost "+choice.cost:"No readings needed")+" · "+x.counts.length+" cases covered"];
}

function Rehearse({x,p,a,choose}:{x:Plan;p:Proof;a:Assembly;choose:Props["choose"]}){
  const [values,write]=useState(()=>x.routes[0].values.map(String));
  const missing=values.some(v=>!Number.isFinite(number(v)));
  const result=missing?undefined:lookup(x,Object.fromEntries(x.required.map((path,j)=>[path,number(values[j])])));
  const rank=result?.rank;
  return <div className="st-block fp-check">
    <div className="pg-line"><h3>Try a reading</h3>
      <Menu label="Fill from" value="" placeholder="Choose load" choose={i=>write(x.routes[Number(i)].values.map(String))}
        options={x.routes.map(r=>({value:String(r.case),label:label(r.case)}))}/></div>
    <div className="fp-measure">
      {x.required.map((path,i)=><Field key={path} label={path} type="number" help={unit(a,path)} value={values[i]}
        onChange={e=>write(values.map((v,j)=>i===j?e.target.value:v))}/>)}
    </div>
    <div className="pg-line fp-decision" role="status">
      {result&&rank!=null?<><div><b>Use #{count(rank)} in simulation</b>
        <small>Matches {result.cases.map(label).join(", ")} · {goal(p,result.loss!)}</small></div>
        <Action onClick={()=>choose(rank)}>Inspect links</Action></>:<b data-pg="warn">
          {missing?"Enter every required reading":"Outside tested ranges"} · No layout</b>}
    </div>
    <small>Only tested cases and their reading errors are covered. An unseen load can look identical on these signals.</small>
  </div>;
}

function Routes({x,a,p,choose,adjust}:{x:Plan;a:Assembly;p:Proof;choose:Props["choose"];adjust?:(layouts:number,budget:number)=>void}){
  const {result:r}=x;
  const picked=r.chosen;
  const [title,detail]=limits(x);
  const point=p.request.objective;
  const show=(n:number)=>point?goal(p,n):"Pass";
  const offer=r.status==="budget"||r.status==="layouts"?r.withinBudget??r.least:null;
  const change=offer!==null&&adjust?{layouts:Math.max(offer,x.settings.layouts),
    budget:Math.max(x.settings.budget,r.levels[Math.min(Math.max(offer,x.settings.layouts),x.counts.length)-1].lowestCost??0)}:null;
  const focus=point?a.goals[point.reading]:undefined;
  return <>
    <div className="st-block fp-heading pg-line" role="status">
      <div><h3 data-pg={picked?"good":"warn"}>{title}</h3><p>{detail}</p></div>
      {change&&adjust&&<Action onClick={()=>adjust(change.layouts,change.budget)}>Try {change.layouts} layouts · budget {change.budget}</Action>}
      {point&&picked&&<div><b>{show(picked.loss)}</b><small>{focus?.name} · worst case</small></div>}
    </div>
    {!p.summary.complete&&<div className="st-block" data-pg="warn">Partial search. Counts and limits apply only to the {count(p.summary.sampled)} tested layouts.</div>}
    <div className="fp-table" tabIndex={0} role="region" aria-label="Load assignments">
      <table>
        <thead><tr><th>Case</th><th>Passing</th><th>Readings</th><th>Layout</th><th>{point?"Worst":"Checks"}</th></tr></thead>
        <tbody>{x.counts.map((total,i)=>{
          const route=x.routes[i];
          return <tr key={i} data-issue={r.witness.includes(i)}>
            <th scope="row">{label(i)}</th><td>{total}</td><td>
              {route?route.values.join(" / ")||"None":"—"}</td>
            <td>{route?<Action aria-label={"Inspect "+label(i)+" layout "+route.rank} onClick={()=>choose(route.rank)}>#{count(route.rank)}</Action>:"—"}</td>
            <td>{route?show(route.loss):"—"}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    <div className="st-block fp-notes">
      <details open={r.status==="ambiguous"}>
        <summary>Cases and indistinguishable readings</summary>
        {x.counts.map((_,i)=><div key={i}><b>{label(i)}</b> · {i?Object.entries(p.request.loads[i-1]).map(([k,v])=>
          k+" = "+v+" "+unit(a,k)).join(", "):"Original settings"}</div>)}
        <p>{r.confusable.length?"Overlaps with all available readings": "No overlapping pairs with all available readings"}</p>
        {r.confusable.map(([i,j])=><span key={i+":"+j}>{label(j)} ↔ {label(i)} </span>)}
        <small>Touching error intervals must have a common response. This also holds across a chain of overlaps.</small>
      </details>
      <details open={r.status==="budget"||r.status==="layouts"}>
        <summary>Layout and cost limits</summary>
        {r.levels.map(l=><div className="pg-line" key={l.layouts}><span>Up to {l.layouts}</span>
          <span>{l.lowestCost===null?"No plan":"Cost from "+l.lowestCost}</span>
          <span>{l.best?show(l.best.loss):l.lowestCost===null?"—":"Over budget"}</span></div>)}
        <small>The last column uses the selected priority within budget. Each case must pass on both time steps.</small>
      </details>
    </div>
    {!!picked&&!!x.required.length&&<Rehearse key={JSON.stringify(x.settings)} x={x} a={a} p={p} choose={choose}/>}
  </>;
}

export function Fallbacks({a,p,active,busy,editable,choose,preset,replay,rotate}:Props){
  const {notify,update}=useStudio();
  const [proposal,review]=useState<{x:Plan;book:Assembly["book"]}>();
  const holder=useRef<HTMLElement>(null);
  function jump(selector:string){
    const el=holder.current?.querySelector<HTMLElement>(selector);
    if(el){el.focus({preventScroll:true});el.scrollIntoView({block:"start"});}
  }
  const [d,set]=useState(()=>form(p,preset??initial(p.request)));
  const {x,error}=useMemo(()=>{
    if(!active)return {};
    try{return {x:analyze(a,p,settings(d))};}
    catch(e){return {error:message(e)};}
  },[d,a,p,active]);
  async function download(){
    if(!x||busy)return;
    try{
      const file=await exportPlan(a,p,x);
      saveFile("fabric1-startup-"+file.policy.slice(3,13)+".json",file.text);
    }catch(e){notify(message(e),true);}
  }
  function lean(){
    if(!x||busy)return;
    try{saveFile("Startup.lean",startupProof(p,x),"text/plain");}
    catch(e){notify(message(e),true);}
  }
  const canRecord=editable&&p.summary.complete&&p.request.loads.length>0&&!!x?.result.chosen;
  const approved=proposal&&proposal.x===x&&canRecord?proposal:undefined;
  function prepare(){
    if(!x||!canRecord||busy)return;
    try{review({x,book:record(a,p,x)});}catch(e){notify(message(e),true);}
  }
  if(!active)return null;
  return <section className="fp" ref={holder} aria-label="Startup plans">
    <div className="st-block pg-line fp-title">
      <div><h3>Choose before startup</h3>
        <small>Test several layouts against different loads. No switching during a run.</small></div>
      <div className="st-actions">
        <div className="fp-jump"><Action onClick={()=>jump(".fp-settings")}>Set limits</Action></div>
        {rotate&&<Action disabled={busy} onClick={rotate}>Rotate loads</Action>}
        {x&&(x.result.chosen||!!x.result.witness.length)&&<Action disabled={busy} onClick={lean}>Lean proof</Action>}
        <Action disabled={busy||!x} onClick={download}>Export plan</Action>
        {canRecord&&!approved&&<Action primary disabled={busy} onClick={prepare}>Keep modes</Action>}
      </div>
    </div>
    {approved&&<div className="st-block pg-line pg-preview">
      <div><h3>Keep {approved.x.counts.length} cases on {p.request.scope||a.root.name}</h3>
        <small>Adds a dormant rule to this local occurrence. Active links stay unchanged. Run Installed modes to check it inside a parent.</small></div>
      <div className="st-actions">
        <Action onClick={()=>review(undefined)}>Cancel</Action>
        <Action primary disabled={busy} onClick={()=>update(()=>approved.book,"Kept startup modes","Modes","")}>Add to draft</Action>
      </div>
    </div>}
    {replay&&<div className="st-block">Replayed plan · {replay.slice(0,15)} · Open the model to edit inputs.</div>}
    <div className="fp-layout">
      <Settings d={d} set={set} p={p} a={a} disabled={busy||!!replay} show={()=>jump(".fp-main")}/>
      <div className="fp-main" tabIndex={-1}>
        {error&&<div className="st-block" role="alert">{error}</div>}
        {x&&<Routes x={x} p={p} a={a} choose={choose} adjust={busy||replay?undefined:(layouts,budget)=>set({...d,layouts,budget:String(budget)})}/>}
        {x&&(x.result.chosen||!!x.result.witness.length)&&<small className="st-block">Lean 4 checks the decision rule against the recorded outcomes and reading ranges. The simulation and costs are outside the proof.</small>}
      </div>
    </div>
  </section>;
}
