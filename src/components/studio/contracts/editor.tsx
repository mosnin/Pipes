"use client";

import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {Input} from "@/components/ui/input";
import type {Definition,PortContract,PortClause} from "@/domain/studio/format";
import {releaseId} from "@/domain/studio/release";
import {Field,Menu} from "../controls";
import {message,useStudio} from "../context";
import type {Controller} from "./control";

type Relation={name:string;terms:Record<string,string>;max:string};
type Form={ranges:Record<string,string[]>;requires:Relation[];provides:Relation[]};
type Drafts=Record<string,Form>;
const asText=(c:PortClause):Relation=>({name:c.name,max:String(c.max),
  terms:Object.fromEntries(Object.entries(c.terms).map(([k,n])=>[k,String(n)]))});
function fields(d:Definition):Form{
  const s=d.portContract;
  return {
    ranges:Object.fromEntries(d.ports.map(p=>[p.id,s?.ranges[p.id]?.map(String)??["",""]])),
    requires:s?.requires?.map(asText)??[],provides:s?.provides?.map(asText)??[]
  };
}
function numeric(v:string,context:string){
  if(!v.trim()||!Number.isFinite(Number(v))||!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v.trim()))
    throw Error("Enter a finite number for "+context+".");
  return Number(v);
}
function coefficient(v:string,title:string){
  return /^-?(?:0|[1-9]\d{0,63})\/[1-9]\d{0,63}$/.test(v.trim())?v.trim():numeric(v,title);
}
function toSpec(d:Form,id:string):PortContract{
  const convert=(r:Relation):PortClause=>{
    const name=r.name.trim();
    if(!name)throw Error("Name each rule in "+id+".");
    const terms=Object.entries(r.terms).filter(([,v])=>v.trim()).map(([k,v])=>[k,coefficient(v,id+" · "+name+" · "+k)]);
    if(!terms.length)throw Error("Give at least one port a weight in "+name+".");
    return {name,terms:Object.fromEntries(terms),max:coefficient(r.max,id+" · "+name)};
  };
  const ranges=Object.fromEntries(Object.entries(d.ranges).map(([k,[lo,hi]])=>[
    k,[numeric(lo,id+" · "+k+" minimum"),numeric(hi,id+" · "+k+" maximum")] as [number,number]
  ]));
  return {ranges,requires:d.requires.map(convert),provides:d.provides.map(convert)};
}

type RulesProps={kind:"requires"|"provides";list:Relation[];ports:Definition["ports"];change:(rows:Relation[])=>void};
function Rules({kind,list,ports,change}:RulesProps){
  const input=kind==="requires";
  const title=input?"Input requirement":"Output guarantee";
  function set(i:number,edit:Partial<Relation>){change(list.map((r,j)=>i===j?{...r,...edit}:r));}
  const choices=ports.filter(p=>!input||p.kind==="info_in");
  return <section className="pc-rules" aria-label={title+"s"}>
    <div className="pc-line"><h3>{title}s · {list.length}</h3>
      <Action disabled={!choices.length||list.length>=32} onClick={()=>change([...list,{name:"",terms:{},max:"0"}])}>
        {input?"Add requirement":"Add guarantee"}
      </Action>
    </div>
    <small>{input?"Restrict the inputs a parent may supply.":"Include at least one output in each promise."}</small>
    {list.map((row,i)=><details className="pc-rule" key={i} open={row.name===""?true:undefined}>
      <summary>{row.name||"New rule"} · ≤ {row.max}</summary>
      <div className="contract-pair">
        <Field label={title+" "+(i+1)} value={row.name} onChange={e=>set(i,{name:e.target.value})}/>
        <Field label={"Upper bound "+(i+1)} value={row.max} onChange={e=>set(i,{max:e.target.value})}/>
      </div>
      <small>Sum of weighted ports ≤ upper bound. Leave unused weights blank. Fractions such as 3/4 are exact.</small>
      <div className="pc-grid">
        {choices.map(p=><Field key={p.id} label={p.id+" weight"} value={row.terms[p.id]??""}
          onChange={e=>set(i,{terms:{...row.terms,[p.id]:e.target.value}})}/>)}
      </div>
      <Action danger onClick={()=>change(list.filter((_,j)=>i!==j))}>Remove rule</Action>
    </details>)}
  </section>;
}

export function EditContracts({c,close}:{c:Controller;close:()=>void}){
  const {a}=useStudio();
  const all=Array.from(a.scopes.values());
  const defs=a.book.definitions.filter(d=>all.some(s=>s.definition.id===d.id));
  const [active,choose]=useState(a.book.root);
  const [data,keep]=useState<Drafts>({});
  const [error,tell]=useState("");
  const def=defs.find(d=>d.id===active)??defs[0];
  const scopes=all.filter(s=>s.definition.id===def.id);
  const state=data[def.id]??fields(def);
  const put=(patch:Partial<Form>)=>{tell("");keep({...data,[def.id]:{...state,...patch}});};
  function range(id:string,j:number,v:string){
    put({ranges:{...state.ranges,[id]:state.ranges[id].map((val,i)=>i===j?v:val)}});
  }
  function preview(){
    try{
      const definitions=Object.fromEntries(Object.entries(data).map(([k,d])=>[k,toSpec(d,k)]));
      tell("");void c.run(async()=>({book:a.book,edit:{source:await releaseId(a.book),definitions}}),"Edited contracts");
    }catch(e){tell(message(e));}
    document.querySelector<HTMLElement>(".pc-scroll")?.scrollTo({top:0});
  }
  return <div className="pc-editor st-block st-list">
    <div className="pc-line"><h3>Edit port contracts</h3>
      <div className="st-actions"><Action onClick={close}>Close editor</Action>
        <Action disabled={c.busy||!Object.keys(data).length} primary onClick={preview}>Check changes</Action></div>
    </div>
    {error&&<p role="alert">{error}</p>}
    <p>Set ranges for every port in each definition. Changes apply to all copies. Switch definitions to edit several together.</p>
    <Menu label="Definition" value={def.id} choose={choose} disabled={c.busy}
      options={defs.map(d=>({value:d.id,label:d.name+" · "+d.id+(data[d.id]?" · edited":d.portContract?"":" · missing")}))}/>
    <small>{scopes.length} installed {scopes.length===1?"copy":"copies"} · {Object.keys(data).length} of {defs.length} definitions edited</small>
    <fieldset disabled={c.busy} className="st-list">
      {def.ports.length?<div className="pc-ranges">
        <div><span>Port</span><span>Minimum</span><span>Maximum</span></div>
        {scopes[0].ports.map(p=><div key={p.id}>
          <span>{p.name}<small>{p.id} · {p.kind==="info_in"?"in":"out"} · {p.unit??"No unit"}</small></span>
          {["minimum","maximum"].map((name,i)=><Input key={name} density="compact" aria-label={p.id+" "+name}
            value={state.ranges[p.id][i]} onChange={e=>range(p.id,i,e.target.value)}/>)}
        </div>)}
      </div>:<p role="alert">Expose input and output signals in the definition before declaring a contract.</p>}
      {(["requires","provides"] as const).map(k=><Rules key={def.id+"."+k} kind={k} ports={def.ports} list={state[k]}
        change={values=>put({[k]:values})}/>)}
    </fieldset>
  </div>;
}
