import { Input } from "@/components/ui/input";
import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {prettyUnit} from "@/domain/studio/evaluate";
import type {Assembly} from "@/domain/studio/assemble";
import {ports,type Request,type Port} from "@/domain/studio/wiring/compile";
import {starting} from "@/domain/studio/wiring/record";
import {planStudy} from "@/domain/studio/wiring/study";
import {message,readings} from "../context";
import {Field,Menu} from "../controls";
import {count,unit,type Modify} from "./format";

function reorder(q:Request,side:"targets"|"sources",path:string):Request{
  const values=q[side],added=!values.includes(path);
  const set=added?[...values,path]:values.filter(v=>v!==path);
  const next={...q,[side]:set};
  const index=(k:"targets"|"sources",i:number)=>next[k].indexOf(q[k][i]);
  function pairs(rows:Request["lock"]){
    return rows.map(([i,j]):[number,number]=>[index("targets",i),index("sources",j)]).filter(([i,j])=>i>=0&&j>=0);
  }
  return {...next,lock:pairs(q.lock),exclude:pairs(q.exclude),broadcast:q.broadcast.map(j=>index("sources",j)).filter(j=>j>=0),start:undefined};
}

function choose(p:Port[],values:string[]){
  return p.map(port=>({port,selected:values.includes(port.path),alias:p.some(other=>
    port.path!==other.path&&port.address===other.address&&values.includes(other.path))}));
}

function Breakdown({a,q}:{a:Assembly;q:Request}){
  let text="",issue=false;
  try{
    const {summary}=planStudy(a,q);
    text=count(summary.total)+" legal · "+count(summary.sampled)+" to test"+(summary.capped?" · compute limit":"");
  }catch(e){issue=true;text=message(e);}
  return <span data-pg={issue?"warn":undefined}>{text}</span>;
}

export function Setup({a,request,run,close}:{a:Assembly;request:Request;run:Modify;close?:()=>void}){
  const [q,set]=useState(request);
  const choices=ports(a,q.scope);
  const targets=new Set(choices.targets.filter(t=>q.targets.includes(t.path)).map(t=>t.address));
  const knobs=Array.from(a.controls.keys()).filter(x=>!targets.has(x));
  const patch=(v:Partial<Request>)=>set({...q,...v});
  function setLoad(j:number,values:Request["loads"][number]){
    patch({loads:q.loads.flatMap((x,i)=>i===j?Object.keys(values).length?[values]:[]:[x])});
  }
  function settings(k:string){
    const part=a.variables.get(k)?.part;
    return part&&"unit" in part?prettyUnit(part.unit):"";
  }
  const scopeOptions=Array.from(a.scopes.values()).filter(s=>s.children.size||s.path===q.scope);
  const none=!choices.sources.some(s=>!s.blocked)||!choices.targets.some(s=>!s.blocked);
  return <form className="fw-setup" onSubmit={e=>{e.preventDefault();run(q);}}>
    <div className="st-block pg-line">
      <Menu label="Parent system" value={q.scope||"$"} options={scopeOptions.map(s=>({
        value:s.path||"$",label:s.name+(s.path?" · "+s.path:" · root")}))}
        choose={v=>set(starting(a,v==="$"?"":v))}/>
      <div className="st-actions">
        <Action onClick={()=>set(starting(a,q.scope))}>Reset</Action>
        {close&&<Action onClick={close}>Cancel</Action>}
        <Action primary type="submit" disabled={none}>Test layouts</Action>
      </div>
    </div>
    <div className="fw-columns">
      {(["sources","targets"] as const).map(key=>{
        const out=key==="sources";
        return <div className="st-block" key={key}>
          <div className="pg-line"><h3>{out?"Outputs":"Inputs"} · {q[key].length} / 12</h3>
            <Action disabled={!q[key].length} onClick={()=>set(q[key].reduce((p,v)=>reorder(p,key,v),q))}>Clear {out?"outputs":"inputs"}</Action>
          </div>
          {!choices[key].length&&<p>No {out?"output":"input"} ports on direct children.</p>}
          {choose(choices[key],q[key]).map(({port:p,selected,alias})=>{
            const j=q[key].indexOf(p.path),blocked=p.blocked||(alias?"Alias selected":"");
            return <div className="fw-check" key={p.path}>
              <label><Input density="compact" type="checkbox" aria-label={(out?"Output ":"Input ")+p.path} checked={selected}
                disabled={!selected&&(!!blocked||q[key].length>=12)} onChange={()=>set(reorder(q,key,p.path))}/>
                <span>{p.path}<small>{blocked||p.name} · {unit(p)}</small></span>
              </label>
              {selected&&out&&<label title="Can be assigned to more than one selected input">
                <Input density="compact" type="checkbox" checked={q.broadcast.includes(j)} aria-label={"Share "+p.path}
                  onChange={e=>patch({start:undefined,broadcast:e.target.checked?[...q.broadcast,j]:q.broadcast.filter(i=>i!==j)})}/>Share</label>}
            </div>;
          })}
        </div>;
      })}
    </div>
    <div className="st-block">
      <h3>Connection rules</h3>
      <p>Each selected input needs one output with matching units. Select Share to reuse a signal. Changes stay inside this occurrence.</p>
      {[...q.lock,...q.exclude].map(([i,j],k)=>{
        const lock=k<q.lock.length,side=lock?"lock":"exclude";
        return <div className="fw-check" key={side+i+"."+j}>
          <span>{lock?"Only":"Never"} {q.sources[j]} → {q.targets[i]}</span>
          <Action onClick={()=>patch({[side]:q[side].filter(([t,s])=>i!==t||j!==s),start:undefined})}>Remove</Action>
        </div>;
      })}
      {!q.lock.length&&!q.exclude.length&&<small>Select a cell in the results matrix to lock or exclude a connection.</small>}
    </div>
    <div className="st-block st-list">
      <div className="pg-line"><h3>Load cases · {q.loads.length+1}</h3>
        <Action disabled={!knobs.length||q.loads.length===5}
          onClick={()=>patch({loads:[...q.loads,{[knobs[0]]:a.controls.get(knobs[0])!}]})}>Add load</Action></div>
      <small>Nominal always runs. Each extra case starts from the original settings.</small>
      {q.loads.map((values,j)=>{
        const add=knobs.find(k=>!Object.hasOwn(values,k));
        return <div key={j} className="fw-load">
          <div className="pg-line"><b>Load {j+1}</b>
            {add&&Object.keys(values).length<16&&<Action onClick={()=>setLoad(j,{...values,[add]:a.controls.get(add)!})}>Add setting</Action>}</div>
          {Object.entries(values).map(([k,v],i)=>{
            const options=knobs.filter(x=>x===k||!Object.hasOwn(values,x));
            const label="Load "+(j+1)+(Object.keys(values).length>1?"."+(i+1):"");
            const remove=()=>Object.fromEntries(Object.entries(values).filter(([x])=>x!==k));
            return <div className="fw-setting" key={k}>
              <Menu label={label+" setting"} value={k} options={options.includes(k)?options:[k,...options]}
                choose={key=>setLoad(j,{...remove(),[key]:a.controls.get(key)!})}/>
              <Field type="number" label={label+" value"+(settings(k)?" · "+settings(k):"")}
                required value={Number.isFinite(v)?v:""} onChange={e=>setLoad(j,{...values,[k]:e.target.valueAsNumber})}/>
              <Action aria-label={"Remove "+label} onClick={()=>setLoad(j,remove())}>Remove</Action>
            </div>;
          })}
        </div>;
      })}
    </div>
    <div className="st-block st-list">
      <h3>Compare passing layouts</h3>
      <div className="fw-columns">
        <Menu label="Measurement" value={String(q.objective?.reading??-1)} options={[{value:"-1",label:"Checks only"},
          ...a.goals.map((g,i)=>({value:String(i),label:g.name+" · "+readings[g.reading]+" · "+g.variable}))]}
          choose={v=>patch({objective:v==="-1"?undefined:{reading:Number(v),direction:q.objective?.direction??"min"}})}/>
        {q.objective&&<Menu label="Worst result across all cases" value={q.objective.direction}
          options={[{value:"min",label:"Minimize maximum"},{value:"max",label:"Maximize minimum"}]}
          choose={v=>patch({objective:{reading:q.objective!.reading,direction:v==="max"?"max":"min"}})}/>}
      </div>
      <div className="fw-columns">
        <Field label="Layout limit" type="number" step={1} min={1} max={128} required value={Number.isFinite(q.limit)?q.limit:""}
          onChange={e=>patch({limit:e.target.valueAsNumber})}/>
        <Field label="Start rank" type="number" placeholder="Spread across all ranks" step={1} min={0} value={q.start??""}
          onChange={e=>patch({start:e.target.value===""?undefined:e.target.valueAsNumber})}/>
      </div>
      <small>Ranks start at zero. A start rank selects consecutive layouts. Leave it blank to sample across the space.</small>
      <div className="pg-line"><Breakdown a={a} q={q}/>
        <div className="st-actions">{close&&<Action onClick={close}>Cancel changes</Action>}
          <Action primary type="submit" disabled={none}>Run study</Action></div>
      </div>
    </div>
  </form>;
}
