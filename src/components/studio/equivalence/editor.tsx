"use client";
import {useMemo,useState} from "react";
import {Action} from "@/components/cloud/ui";
import {replacement,type Plan} from "@/domain/studio/equivalence/model";
import {useStudio} from "../context";
import {initial,stocks} from "./use-comparison";

type Channel=Plan["sources"][number];
const split=(c:Channel):[string,string]=>typeof c==="string"?[c,c]:[c[0],c[1]];
function Channels({title,left,right,list,max,change}:{title:string;left:string[];right:string[];list:Channel[];max:number;change:(list:Channel[])=>void}){
  const more=left.find(x=>right.includes(x)&&!list.some(c=>split(c).every(k=>k===x)));
  const add=more??left[0];
  return <section>
    <h3>{title} <small>{list.length} / {max}</small>
      <Action disabled={!add||!right.length||list.length>=max}
        onClick={()=>change([...list,more??[add,right[0]]])}>Add {title==="Disturbances"?"input":"reading"}</Action>
    </h3>
    <div className="eq-fields eq-label"><span>Original stock</span><span>Candidate stock</span></div>
    {list.map((item,i)=>{
      const pair=split(item);
      return <div className="eq-fields" key={i}>
        {[left,right].map((paths,k)=><select key={k} aria-label={title+" "+(i+1)+(k?" candidate":" original")} value={pair[k]}
          onChange={e=>{
            pair[k]=e.target.value;
            change(list.map((x,j)=>i!==j?x:pair[0]===pair[1]?pair[0]:pair));
          }}>
          {!paths.includes(pair[k])&&<option disabled value={pair[k]}>Choose a stock</option>}
          {paths.map(x=><option key={x}>{x}</option>)}
        </select>)}
        <Action disabled={list.length===1} onClick={()=>change(list.filter((_,j)=>i!==j))}>Remove</Action>
      </div>;
    })}
  </section>;
}
export function Editor({base,run,busy}:{base:Plan;run:(plan:Plan)=>void;busy:boolean}){
  const {a}=useStudio();
  const [plan,set]=useState(base);
  const [draft,change]=useState<Record<string,string>>(()=>Object.fromEntries(Object.entries(base.settings).map(([x,v])=>[x,String(v)])));
  const [key,pick]=useState("");
  const candidate=useMemo(()=>{
    try{return {a:replacement(a,plan.install)};}catch(e){return {issue:e instanceof Error?e.message:"Check the replacement."};}
  },[a,plan.install]);
  const names=[...(candidate.a?.controls.keys()??[])].filter(k=>!Object.hasOwn(draft,k)&&
    (!plan.switching||!a.book.switching?.modes.some(m=>Object.hasOwn(m.settings,k))));
  const setting=names.includes(key)?key:names[0];
  const bad=Object.values(draft).some(n=>!n.trim()||!Number.isFinite(Number(n)));
  const left=stocks(a),right=candidate.a?stocks(candidate.a):[];
  const missing=[...plan.sources,...plan.readings].some(c=>!right.includes(split(c)[1]));
  return <form className="eq-editor" onSubmit={e=>{
    e.preventDefault();
    if(!busy&&!bad&&!missing&&candidate.a)run({...plan,settings:Object.fromEntries(Object.entries(draft).map(([x,v])=>[x,Number(v)]))});
  }}>
    <div>
      <h3>Candidate <small>Local comparison</small></h3>
      {a.book.switching&&<label className="eq-check"><input type="checkbox" checked={plan.switching}
        onChange={e=>set({...plan,switching:e.target.checked})}/>Include allowed regime changes</label>}
      {a.book.family?.slots.map(({path,options})=><label className="eq-key" key={path}>{path}
        <select value={plan.install[path]??""} onChange={e=>{
          const install={...plan.install};
          if(e.target.value)install[path]=e.target.value;else delete install[path];
          set({...plan,install});
        }}>
          <option value="">Keep installed</option>
          {options.map(v=><option key={v}>{v}</option>)}
        </select>
      </label>)}
      {candidate.issue&&<p role="alert">{candidate.issue}</p>}
      <div className="eq-key">
        <select aria-label="Available setting" value={setting??""} onChange={e=>pick(e.target.value)}>
          {!names.length&&<option value="">No more settings</option>}
          {names.map(k=><option key={k}>{k}</option>)}
        </select>
        <Action disabled={!setting||Object.keys(draft).length>=48} onClick={()=>change({...draft,[setting]:String(candidate.a?.controls.get(setting))})}>Add setting</Action>
      </div>
      {Object.entries(draft).map(([path,value])=><div className="eq-fields" key={path}>
        <span>{path}<small>Original {a.controls.get(path)??"–"}</small></span>
        <input type="number" step="any" required aria-label={"Candidate "+path} value={value} onChange={e=>change({...draft,[path]:e.target.value})}/>
        <Action onClick={()=>{const next={...draft};delete next[path];change(next);}}>Remove</Action>
      </div>)}
      <p>Pair physical stocks with identical declared units. Compare the change from each design’s own baseline after the same unit disturbance.</p>
      <p>Changing a starting value or constant offset alone can leave the response unchanged.</p>
    </div>
    <div>
      <Channels title="Disturbances" left={left} right={right} list={plan.sources} max={8} change={sources=>set({...plan,sources})}/>
      <Channels title="Readings" left={left} right={right} list={plan.readings} max={16} change={readings=>set({...plan,readings})}/>
      {missing&&<p role="alert">Remap stocks that changed in the replacement.</p>}
      <div className="eq-foot">
        <Action disabled={busy} onClick={()=>{const next=initial(a);set(next);change(Object.fromEntries(Object.entries(next.settings).map(([k,v])=>[k,String(v)])));}}>Reset</Action>
        <Action primary type="submit" disabled={busy||bad||missing||!candidate.a||!left.length}>Compare designs</Action>
      </div>
    </div>
  </form>;
}
