"use client";
import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import {switchingSchema,type Switching} from "@/domain/studio/format";
import {initial} from "@/domain/studio/switching/model";
import type {Report} from "@/domain/studio/switching/assess";
import type {Trace,Challenge} from "@/domain/studio/switching/trace";
import {useStudio} from "../context";
import {Field,Menu} from "../controls";
import {stateName} from "./display";

const draft=(plan:Switching)=>plan.modes.map(m=>({...m,hold:String(m.hold),
  settings:Object.fromEntries(Object.entries(m.settings).map(([k,v])=>[k,String(v)]))}));
type Draft=ReturnType<typeof draft>[number];
const valid=(s:string)=>!!s.trim()&&Number.isFinite(Number(s));
export function Policy({r,busy,solve}:{r?:Report;busy:boolean;solve:(p:Switching,s:string)=>void}){
  const {a}=useStudio();
  const [rows,set]=useState(()=>draft(r?.plan??initial(a)));
  const [index,pick]=useState(0);
  const [scope,at]=useState(r?.scope||"@");
  const [setting,choose]=useState("");
  const current=rows[index];
  const edit=(patch:Partial<Draft>)=>set(rows.map((m,i)=>i===index?{...m,...patch}:m));
  const choices=[...a.controls.entries()].filter(([k])=>!(k in current.settings)).map(([value])=>({
    value,label:(a.variables.get(value)?.part.name??"Setting")+" · "+value
  }));
  const key=choices.find(c=>c.value===setting)?.value??choices[0]?.value;
  function add(){
    let i=rows.length+1;
    while(rows.some(x=>x.id==="regime"+i))i++;
    const id="regime"+i;
    set([...rows.map(r=>r===current?{...r,next:[...r.next,id]}:r),{...current,id,name:"Regime "+i,next:[current.id]}]);
    pick(rows.length);choose("");
  }
  function remove(){
    set(rows.filter(m=>m!==current).map(m=>({...m,next:m.next.filter(id=>id!==current.id)})));
    pick(0);choose("");
  }
  const plan={modes:rows.map(m=>({...m,hold:valid(m.hold)?Number(m.hold):NaN,settings:Object.fromEntries(
    Object.entries(m.settings).map(([key,value])=>[key,valid(value)?Number(value):NaN]))}))};
  const parsed=switchingSchema.safeParse(plan);
  return <div className="swt-inspect">
    <section className="swt-left">
      <div className="st-strip"><h3>Regimes · {rows.length} / 8</h3><Action onClick={add} disabled={rows.length===8||busy}>Add regime</Action></div>
      {rows.map((m,i)=><SurfaceButton key={m.id} surface="studioStabilityScope" aria-pressed={i===index}
        aria-label={"Edit "+m.id} onClick={()=>{pick(i);choose("");}}>
        <span><strong>{m.name||m.id}</strong><small>{m.id} · {m.next.length} exits</small></span>
        <span>{m.hold||"?"} {a.book.time.unit}</span>
      </SurfaceButton>)}
      <div className="fb-fields">
        <Menu label="System boundary" value={scope} choose={at} options={[...a.scopes.values()].map(n=>({
          value:n.path||"@",label:n.path?n.name+" · "+n.path:"Full system"
        }))}/>
        <div className="st-actions">
          <Action primary disabled={busy||!parsed.success} onClick={()=>{if(parsed.success)solve(parsed.data,scope==="@"?"":scope);}}>Check policy</Action>
          <Action disabled={busy} onClick={()=>{set(draft(initial(a)));pick(0);at("@");choose("");}}>Reset policy</Action>
        </div>
      </div>
      {!parsed.success&&<p role="alert" className="iv-warning">Check the name, minimum hold and settings in every regime.</p>}
      <p className="iv-note">A regime can stay active indefinitely. Select the allowed next regimes for each row. A row with no exits stays active permanently.</p>
    </section>
    <section className="iv-side">
      <div className="st-strip"><h3>{current.name||current.id} · {current.id}</h3>
        <Action disabled={rows.length<=2||busy} onClick={remove}>Remove regime</Action></div>
      <div className="swt-edit">
        <Field label="Regime name" value={current.name} maxLength={60} onChange={e=>edit({name:e.target.value})}/>
        <Field label={"Minimum hold ("+a.book.time.unit+")"} value={current.hold} min="0" type="number" onChange={e=>edit({hold:e.target.value})}/>
      </div>
      <div className="st-strip"><h3>Allowed handoffs</h3><small>Row → column</small></div>
      <div className="swt-grid" style={{gridTemplateColumns:"minmax(85px,1fr) repeat("+rows.length+",minmax(44px,1fr))"}}>
        <span/><>{rows.map((m,i)=><small key={m.id} title={m.name}>{i+1}</small>)}</>
        {rows.map((m,i)=><div className="swt-row" key={m.id}>
          <span data-current={i===index}>{i+1} · {m.name}</span>
          {rows.map((n,j)=>i===j?<span key={n.id}>·</span>:<SurfaceButton key={n.id}
            surface="studioHandoff" disabled={busy} aria-pressed={m.next.includes(n.id)}
            aria-label={"Allow "+m.id+" to "+n.id}
            onClick={()=>set(rows.map(x=>x!==m?x:{...m,next:m.next.includes(n.id)?m.next.filter(id=>id!==n.id):[...m.next,n.id]}))}>
            {m.next.includes(n.id)?"✓":"–"}</SurfaceButton>)}
        </div>)}
      </div>
      <div className="st-strip"><h3>Settings for {current.name}</h3><small>All others use system defaults</small></div>
      {choices.length>0&&<div className="swt-line">
        <Menu label="Setting" options={choices} value={key} choose={choose}/>
        <Action disabled={busy||Object.keys(current.settings).length>=48} onClick={()=>edit({settings:{...current.settings,[key]:String(a.controls.get(key))}})}>Add setting</Action>
      </div>}
      {Object.keys(current.settings).map(path=><div className="swt-line" key={path}>
        <Field label={path} type="number" value={current.settings[path]} onChange={e=>edit({settings:{...current.settings,[path]:e.target.value}})}/>
        <Action aria-label={"Remove "+path} onClick={()=>edit({settings:Object.fromEntries(Object.entries(current.settings).filter(([p])=>p!==path))})}>Remove</Action>
      </div>)}
      <p className="iv-note">Checking a policy leaves the draft unchanged. Keep policy becomes available for a changed full-system plan with a decay proof. The stored policy describes the model. It cannot start or change a running operation.</p>
    </section>
  </div>;
}

export function Experiment({r,t,busy,simulate}:{r:Report;t?:Trace;busy:boolean;simulate:(c:Challenge)=>void}){
  const [input,select]=useState(t?.input??r.states[0].path);
  const [amplitude,edit]=useState(String(t?.amplitude??1));
  const [count,repeat]=useState(String(t?.repeats??5));
  const [legs,update]=useState(()=>(t?.curve.schedule??r.cycle).map(l=>({id:r.modes[l.mode].id,duration:String(l.duration)})));
  const options=r.modes.map(m=>({value:m.id,label:m.name+" · "+m.id}));
  const regime=(id:string)=>r.plan.modes.find(m=>m.id===id)!;
  const number=Number(count),delta=Number(amplitude);
  const validInput=valid(amplitude)&&Math.abs(delta)>=1e-9&&Math.abs(delta)<=1e9&&Number.isInteger(number)&&number>=1&&number<=12;
  function issue(i:number){
    const l=legs[i],m=regime(l.id);
    if(!valid(l.duration)||Number(l.duration)<=0||Number(l.duration)<m.hold||Number(l.duration)>1e6)return "Check duration";
    if(legs.length>1&&!m.next.includes(legs[(i+1)%legs.length].id))return "No handoff to "+regime(legs[(i+1)%legs.length].id).name;
    return "";
  }
  function append(){
    const last=regime(legs.at(-1)!.id);
    const k=last.next[0]??options[0].value;
    update([...legs,{id:k,duration:String(regime(k).hold||1)}]);
  }
  return <div className="swt-inspect">
    <section className="swt-left">
      <div className="st-strip"><h3>Initial disturbance</h3></div>
      <div className="fb-fields">
        <Menu label="Starting state" value={input} choose={select}
          options={r.states.map(c=>({value:c.path,label:stateName(c.path)}))}/>
        <Field type="number" label="Deviation" value={amplitude} onChange={e=>edit(e.target.value)}/>
        <Field type="number" label="Cycles" min="1" max="12" step="1" value={count} onChange={e=>repeat(e.target.value)}/>
        <Action primary disabled={busy||!validInput||legs.some((_,i)=>!!issue(i))} onClick={()=>simulate({
          input,amplitude:delta,repeats:number,schedule:legs.map(l=>({...l,duration:Number(l.duration)}))
        })}>Replay cycle</Action>
      </div>
      <p className="iv-note">Use up to twelve repeats. The chart compares the same handoffs at different times. Each period has sixteen samples. Export the CSV to retain this experiment separately.</p>
    </section>
    <section className="iv-side">
      <div className="st-strip"><h3>Periods in one cycle</h3><Action disabled={busy||legs.length>=12} onClick={append}>Add period</Action></div>
      {legs.map((m,i)=><div key={i} className="swt-leg">
        <div className="swt-edit">
          <Menu label={"Regime "+(i+1)} options={options} value={m.id} choose={id=>update(legs.map((q,k)=>i===k?{id,duration:String(regime(id).hold||1)}:q))}/>
          <Field label={"Duration "+(i+1)} type="number" value={m.duration} min={regime(m.id).hold} onChange={e=>update(legs.map((l,k)=>i===k?{...l,duration:e.target.value}:l))}/>
        </div>
        <div className="st-strip">
          {issue(i)?<span role="alert" data-tone="bad">{issue(i)}</span>:<small>Minimum {regime(m.id).hold} {r.unit}</small>}
          <Action disabled={busy||legs.length===1} aria-label={"Remove period "+(i+1)} onClick={()=>update(legs.filter((_,k)=>i!==k))}>Remove</Action>
        </div>
      </div>)}
      <p className="iv-note">End at a regime that can hand off to the first one. One period alone means the regime stays fixed. A different experiment does not change the original proof or its example cycle.</p>
    </section>
  </div>;
}
