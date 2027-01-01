"use client";
import { Textarea, Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {useMemo,useState} from "react";
import {Action} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import type {Request} from "@/domain/studio/diagnosis/model";
import {replacement} from "@/domain/studio/equivalence/model";
import type {Assembly} from "@/domain/studio/assemble";
import {stocks} from "../equivalence/use-comparison";
import {useStudio} from "../context";

type Test=Request["tests"][number];
type Design=Request["designs"][number];
type Props={tab:"Source"|"Tests"|"Designs";original:Request;apply:(plan:Request)=>void;busy:boolean;close:()=>void;warn:(text:string)=>void};

function stockUnit(a:Assembly|undefined,path:string){
  const part=a?.variables.get(path)?.part;
  return part?.kind==="stock"?part.unit:"";
}
function available(prefix:string,items:{id:string}[]){
  for(let i=1;;i++)if(!items.some(q=>q.id===prefix+i))return prefix+i;
}
function setKey<T>(record:Record<string,T>={},key:string,value?:T){
  const draft={...record};
  if(value===undefined)delete draft[key];
  else draft[key]=value;
  return draft;
}
function replace<T>(a:T[],i:number,value:T){
  return a.map((v,j)=>i===j?value:v);
}
function remove<T>(a:T[],i:number){return a.filter((_,j)=>i!==j);}
const num=(v:number)=>Number.isFinite(v)?v:"";

export function Edit({tab,original,apply,busy,close,warn}:Props){
  const [p,set]=useState(original);
  const [text,write]=useState(()=>JSON.stringify(original,null,2));
  const tests=tab==="Tests";
  const entries=tests?p.tests:p.designs;
  const [idx,pick]=useState(0);
  const copy=()=>{
    const id=available(tests?"test":"design",entries);
    if(tests)set({...p,tests:[...p.tests,{...p.tests[idx],id}]});
    else set({...p,designs:[...p.designs,{...p.designs[idx],id,group:id}]});
    pick(entries.length);
  };
  const drop=()=>{
    if(tests)set({...p,tests:remove(p.tests,idx)});
    else set({...p,designs:remove(p.designs,idx)});
    pick(Math.min(idx,entries.length-2));
  };
  const run=()=>{
    if(tab==="Source"){
      try{const raw=JSON.parse(text);apply(raw);}
      catch{warn("Enter the plan object in JSON.");}
      return;
    }
    const used=new Set(p.tests.map(t=>t.station??t.id));
    const fees=Object.fromEntries(Object.entries(p.fees??{}).filter(([k])=>used.has(k)));
    const keys=new Set(p.tests.flatMap(t=>[t.input,t.reading]));
    const designs=p.designs.map(d=>({...d,addresses:Object.fromEntries(Object.entries(d.addresses??{}).filter(([k])=>keys.has(k)))}));
    apply({...p,fees,designs});
  };
  return <form onSubmit={e=>{e.preventDefault();run();}}>
    <div className="dx-tools">
      <Action primary type="submit" disabled={busy}>Apply {tab.toLowerCase()}</Action>
      <Action disabled={busy} onClick={close}>Discard</Action>
      {tab!=="Source"&&<>
        <Action disabled={busy||!entries.length||entries.length>=(tests?16:8)} onClick={copy}>Duplicate {tests?"test":"design"}</Action>
        <Action disabled={busy||entries.length<=(tests?1:2)} onClick={drop}>Remove</Action>
      </>}
    </div>
    {tab==="Source"?<div className="dx-source">
      <p>Use one plan object. Each test starts from a reset. Use the same station ID for shared equipment. Applying replaces the plan and clears readings.</p>
      <Textarea density="compact" aria-label="Experiment source" value={text} onChange={e=>write(e.target.value)} maxLength={131072} autoComplete="off" spellCheck={false}/>
    </div>:<div className="dx-edit">
      <nav aria-label={tab+" in plan"}>
        {entries.map((q,i)=><SurfaceButton type="button" key={i} aria-pressed={i===idx} onClick={()=>pick(i)}>
          <strong>{q.id||"Untitled"}</strong>
          <small>{"cost" in q?(q.station??q.id)+" · "+q.cost+(q.cost===1?" credit":" credits"):(q.group??q.id)}</small>
        </SurfaceButton>)}
      </nav>
      {tests&&p.tests[idx]?<TestFields key={idx} t={p.tests[idx]} p={p} write={(next,fees=p.fees)=>set({...p,fees,tests:replace(p.tests,idx,next)})}/>:
        !tests&&p.designs[idx]?<DesignFields key={idx} d={p.designs[idx]} p={p} write={d=>set({...p,designs:replace(p.designs,idx,d)})}/>:null}
    </div>}
  </form>;
}

function TestFields({p,t,write}:{p:Request;t:Test;write:(t:Test,fees?:Request["fees"])=>void}){
  const {a}=useStudio();
  const station=t.station??t.id;
  const modes=p.switching?a.book.switching?.modes:undefined;
  const paths=stocks(a);
  const next=(i:number)=>!modes?[]:i===0?modes:modes.filter(m=>modes.find(q=>q.id===t.visits[i-1].mode)?.next.includes(m.id));
  const more=next(t.visits.length)[0];
  const update=(i:number,visit:Test["visits"][number])=>write({...t,visits:replace(t.visits,i,visit)});
  return <section className="dx-fields">
    <h3>Test settings<small>One pulse · one observation</small></h3>
    <label>Test ID<Input density="compact" required maxLength={64} value={t.id} onChange={e=>write({...t,id:e.target.value})}/></label>
    <label>Station<Input density="compact" required maxLength={64} value={station} onChange={e=>write({...t,station:e.target.value})}/></label>
    <label>Station setup fee<Input density="compact" type="number" required min={0} max={1000000} step={1}
      value={num(p.fees?.[station]??0)} onChange={e=>write(t,{...p.fees,[station]:e.target.valueAsNumber})}/></label>
    <label>Test cost<Input density="compact" type="number" required min={0} max={1000000} step={1} value={num(t.cost)} onChange={e=>write({...t,cost:e.target.valueAsNumber})}/></label>
    <p className="dx-note">The setup fee applies once to every plan using this station. Tests at the same station can fail together.</p>
    {(["input","reading"] as const).map(k=><label key={k}>{k==="input"?"Pulse stock":"Read stock"}
      <Select size="sm" value={t[k]}
        onValueChange={choice=>write({...t,[k]:choice})}
        options={paths.map(x=>({value:x,label:`${x} · ${stockUnit(a,x)}`}))} />
    </label>)}
    <label>Pulse size<Input density="compact" type="number" required step="any" value={num(t.pulse??1)} onChange={e=>write({...t,pulse:e.target.valueAsNumber})}/></label>
    <label>Absolute tolerance<Input density="compact" type="number" required min={0} step="any" value={num(t.tolerance)} onChange={e=>write({...t,tolerance:e.target.valueAsNumber})}/></label>
    <h3>Visits<small>Duration in {a.book.time.unit}</small></h3>
    {t.visits.map((v,i)=><div className="dx-row" key={i}>
      <Select size="sm" aria-label={"Regime "+(i+1)} disabled={!modes} value={v.mode}
        onValueChange={choice=>update(i,{...v,mode:choice})}
        options={!modes?[{value:"fixed",label:"Fixed"}]:modes.map(m=>({
          value:m.id,label:`${m.name} · min ${m.hold}`,disabled:!next(i).includes(m)
        }))} />
      <Input density="compact" aria-label={"Duration "+(i+1)} type="number" value={num(v.duration)} min={Math.max(1e-8,modes?.find(m=>m.id===v.mode)?.hold??0)}
        required step="any" onChange={e=>update(i,{...v,duration:e.target.valueAsNumber})}/>
      <Action disabled={t.visits.length===1} onClick={()=>write({...t,visits:remove(t.visits,i)})}>Remove</Action>
    </div>)}
    {modes&&<div className="dx-tools"><Action disabled={!more||t.visits.length>=12} onClick={()=>write({...t,visits:[
      ...t.visits,{mode:more.id,duration:Math.max(1,more.hold)}
    ]})}>Add visit</Action></div>}
  </section>;
}

function DesignFields({p,d,write}:{p:Request;d:Design;write:(q:Design)=>void}){
  const {a}=useStudio();
  const candidate=useMemo(()=>{
    try{return {a:replacement(a,d.install??{})};}
    catch(e){return {error:e instanceof Error?e.message:"Invalid replacement."};}
  },[a,d.install]);
  const paths=candidate.a?stocks(candidate.a):[];
  const used=new Set(p.switching?a.book.switching?.modes.flatMap(m=>Object.keys(m.settings)):[]);
  const options=[...(candidate.a?.controls.keys()??[])].filter(k=>!used.has(k)&&!Object.hasOwn(d.settings??{},k));
  const [selected,pick]=useState("");
  const key=options.includes(selected)?selected:options[0];
  const required=[...new Set(p.tests.flatMap(t=>[t.input,t.reading]))];
  return <section className="dx-fields">
    <h3>Design settings</h3>
    <label>Design ID<Input density="compact" required value={d.id} maxLength={64} onChange={e=>write({...d,id:e.target.value})}/></label>
    <label>Group<Input density="compact" required value={d.group??d.id} maxLength={64} onChange={e=>write({...d,group:e.target.value})}/></label>
    <p className="dx-note">Give designs the same group only if they support the same decision. Every pair in different groups must be distinguishable.</p>
    {a.book.family?.slots.map(s=><label key={s.path}>{s.path}
      <Select size="sm" value={d.install?.[s.path]??""}
        onValueChange={choice=>write({...d,install:setKey(d.install,s.path,choice||undefined)})}
        options={[{value:"",label:"Keep installed"},...s.options.map(v=>({value:v,label:v}))]} />
    </label>)}
    {candidate.error&&<p role="alert" className="iv-warning">{candidate.error}</p>}
    <h3>Parameter changes</h3>
    {Object.entries(d.settings??{}).map(([k,v])=><div className="dx-row" key={k}>
      <span>{k}<small>Original · {candidate.a?.controls.get(k)??"Unavailable"}</small></span>
      <Input density="compact" type="number" step="any" required aria-label={"Value of "+k} value={num(v)} onChange={e=>write({...d,settings:setKey(d.settings,k,e.target.valueAsNumber)})}/>
      <Action onClick={()=>write({...d,settings:setKey(d.settings,k)})}>Remove</Action>
    </div>)}
    <div className="dx-add">
      <Select size="sm" aria-label="Parameter to change" disabled={!options.length} value={key??""} placeholder="No more parameters"
        onValueChange={choice=>pick(choice)}
        options={options.map(k=>({value:k,label:k}))} />
      <Action disabled={!key||Object.keys(d.settings??{}).length>=48} onClick={()=>write({...d,settings:setKey(d.settings,key,candidate.a!.controls.get(key)!)})}>Add setting</Action>
    </div>
    <h3>Stock addresses</h3>
    {required.map(k=><label key={k}>{k}
      <Select size="sm" value={d.addresses?.[k]??k} placeholder="Choose an address"
        onValueChange={choice=>write({...d,addresses:setKey(d.addresses,k,choice===k?undefined:choice)})}
        options={paths.map(v=>({value:v,label:`${v} · ${stockUnit(candidate.a,v)}`}))} />
    </label>)}
    {Object.keys(d.addresses??{}).filter(k=>!required.includes(k)).map(k=><div className="dx-tools" key={k}>
      <span>{k} no longer used</span>
      <Action onClick={()=>write({...d,addresses:setKey(d.addresses,k)})}>Remove mapping</Action>
    </div>)}
  </section>;
}
