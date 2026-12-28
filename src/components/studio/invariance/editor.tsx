"use client";

import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {occurrences} from "@/domain/studio/composition";
import {editDefinition} from "@/domain/studio/editing";
import type {Operating} from "@/domain/studio/format";
import {Head,Field,Menu,toggleList} from "../controls";
import {useStudio} from "../context";
import {unit} from "./display";

const titles={stocks:"Stock",inputs:"Varying input",outputs:"Output",tune:"Shared setting"};
type Row={set:keyof Operating;path:string;lo:string;hi:string};
function entries(rules?:Operating){
  const list:Row[]=[];
  for(const set of ["stocks","inputs","outputs","tune"] as const){
    const ranges=set==="tune"?(rules?.tune?[rules.tune]:[]):rules?.[set]??[];
    for(const {path,lo,hi} of ranges)list.push({set,path,lo:String(lo),hi:String(hi)});
  }
  return list;
}
function pack(rows:Row[]){
  if(!rows.length)return null;
  const result:Operating={};
  for(const x of rows){
    const v={path:x.path,lo:Number(x.lo),hi:Number(x.hi)};
    if(x.set==="tune")result.tune=v;
    else (result[x.set]??=[]).push(v);
  }
  return result;
}

export function LimitsEditor({close}:{close:()=>void}){
  const {a,scope}=useStudio();
  const [at,select]=useState(scope.path);
  const path=a.scopes.has(at)?at:"";
  return <LimitsForm {...{close,select,path}} key={path}/>;
}

function LimitsForm({close,select,path}:{close:()=>void;select:(path:string)=>void;path:string}){
  const {a,update}=useStudio();
  const def=a.scopes.get(path)!.definition;
  const copies=occurrences(a,def.id);
  const many=copies.length>1;
  const [mode,choose]=useState<"Here"|"All copies">("Here");
  const [rows,set]=useState(()=>entries(def.operating));
  const dirty=JSON.stringify(rows)!==JSON.stringify(entries(def.operating));
  const local=many&&mode==="Here";
  const prefix=path?path+".":"";
  const tune=rows.some(r=>r.set==="tune");
  const options:{value:string;label:string;row:Row}[]=[];
  for(const [name,v] of a.variables){
    const part=v.part;
    if(!name.startsWith(prefix)||part.kind==="cloud")continue;
    const short=name.slice(prefix.length);
    const add=(set:keyof Operating)=>{
      if(rows.some(r=>r.path===short&&r.set===set))return;
      const row={set,path:short,lo:"",hi:""};
      options.push({value:set+"/"+short,label:titles[set]+" · "+short,row});
    };
    if(part.kind==="stock")add("stocks");
    else if(part.kind==="constant"){
      if(!rows.some(r=>r.path===short)){
        add("inputs");
        if(!tune&&a.controls.has(name))add("tune");
      }
    }else add("outputs");
  }
  function apply(){
    const ok=update(()=>editDefinition(a,path,[{op:"operating",value:pack(rows)}],local),
      "Updated limits in this draft.","Invariance","");
    if(ok)close();
  }
  const valid=({lo,hi}:Row)=>!!lo.trim()&&!!hi.trim()&&Number.isFinite(Number(lo))&&Number.isFinite(Number(hi))&&Number(lo)<Number(hi);
  const disabled=!dirty||!rows.every(valid);
  const actions=<div className="st-actions"><Action onClick={close}>Cancel</Action>
    <Action primary disabled={disabled} onClick={apply}>Update limits</Action></div>;
  return <>
    <Head title="Edit operating limits" detail="Attach ranges to a definition or to one installed copy. The full system is checked after each update.">{actions}</Head>
    <div className="iv-layout iv-edit">
      <div>
        <div className="iv-owner">
          <Menu label="Where to edit" disabled={dirty} value={path||"/"} choose={x=>select(x==="/"?"":x)}
            options={[...a.scopes].map(([p,s])=>({value:p||"/",label:s.name+" · "+(p||"Root")}))}/>
          {many&&toggleList(["Here","All copies"] as const,mode,choose,"Where changes apply")}
        </div>
        {many&&<div className="iv-note" role="status">{local?"This creates a private copy for "+path+". Other copies keep their limits.":"This changes all "+copies.length+" uses of "+def.name+"."}
          <details><summary>Installed copies · {copies.length}</summary>{copies.map(s=><div key={s.path}>{s.path}</div>)}</details></div>}
        {!!rows.length&&rows.map((r,i)=>{
          const v=a.variables.get(prefix+r.path)?.part;
          const input=(key:"lo"|"hi",label:string)=><Field type="number" label={label+" "+r.path} value={r[key]}
            onChange={e=>set(rows.map((x,j)=>i===j?{...x,[key]:e.target.value}:x))}/>;
          return <div className="iv-rule" key={r.path+r.set}>
            <span><strong>{r.path}</strong><small>{titles[r.set]}{v&&"unit" in v&&v.unit&&unit(v.unit)?" · "+unit(v.unit):""}{!v?" · missing":""}</small></span>
            {input("lo","Lower")}{input("hi","Upper")}
            <Action aria-label={"Remove limit for "+r.path} onClick={()=>set(rows.filter(x=>x!==r))}>Remove</Action>
          </div>;
        })}
        <div className="iv-picker">
          <Menu label="Add a limit" options={options} value="" placeholder="Select quantity" choose={id=>{
            const option=options.find(o=>o.value===id);
            if(option)set([...rows,option.row]);
          }}/>
          {!rows.every(valid)&&<small role="status">Enter a finite lower value below the upper value for each quantity.</small>}
        </div>
        {rows.length>6&&<div className="iv-picker">{actions}</div>}
      </div>
      <aside className="iv-side">
        <div className="st-strip"><h3>{def.name}</h3><span>{rows.length} limits</span></div>
        <p className="iv-note">Use the same units as the model. Paths start here. A child’s limits travel with it when you reuse it.</p>
        <p className="iv-note"><strong>Stocks</strong> need a lower and upper bound. If two components refer to the same storage, the checker uses the intersection.</p>
        <p className="iv-note"><strong>Varying inputs</strong> can change independently within the range. A connected input is checked against the signal supplied to it.</p>
        <p className="iv-note"><strong>Outputs</strong> must stay within bounds for every permitted combination of stocks and inputs.</p>
        <p className="iv-note">Choose at most one <strong>shared setting</strong> across the entire system. Include its installed value. All other constants stay fixed.</p>
      </aside>
    </div>
  </>;
}
