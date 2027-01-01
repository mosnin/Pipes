"use client";
import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import type {Propagation} from "@/domain/studio/format";
import {Field,Menu} from "../controls";
import {Pages} from "../merge/shared";
import type {Sheet} from "./worker";

type Row={rate:string;limit:string};
const parse=(s:string,title:string,signed=false)=>{
  const n=Number(s);
  if(!s.trim()||!Number.isFinite(n)||(!signed&&n<0))throw Error("Use a "+(signed?"finite":"nonnegative")+" number for "+title+".");
  return n;
};
export function Edit({s,send,busy,cancel}:{s:Sheet;send:(v:Propagation)=>void;busy:boolean;cancel:()=>void}){
  const plan=s.book.propagation;
  const [rows,set]=useState<Row[]>(()=>s.states.map(v=>{
    const row=plan?.loads.find(x=>x.state===v.path);
    return {rate:String(row?.rate??0),limit:String(row?.limit??"")};
  }));
  const [options,design]=useState(()=>plan?.options.map(x=>({path:x.path,to:String(x.to)}))??[]);
  const [error,warn]=useState("");
  const choices=s.controls.filter(([path])=>!options.some(v=>v.path===path));
  const [pick,select]=useState("");
  const next=choices.find(([v])=>v===pick)??choices[0];
  const [end,change]=useState("0");
  const unit=s.book.time.unit;
  function edit(i:number,data:Partial<Row>){
    set(rows.map((r,j)=>i===j?{...r,...data}:r));
    warn("");
  }
  function submit(){
    try{
      const loads=s.states.flatMap(({path},i)=>{
        const rate=parse(rows[i].rate,path);
        const limit=rows[i].limit===""?undefined:parse(rows[i].limit,path);
        return !rate&&limit===undefined?[]:[{state:path,rate,limit}];
      });
      if(!loads.length)throw Error("Supply a rate or a limit for at least one state.");
      const changes=options.map(({path,to})=>({path,to:parse(to,path,true)}));
      warn("");send({loads,options:changes});
    }catch(e){warn(e instanceof Error?e.message:"Check the plan.");}
  }
  const missing=plan?.loads.filter(x=>!s.states.some(v=>v.path===x.state));
  return <section aria-label="Load plan">
    <div className="st-block">
      <h3>Rate bounds and deviation limits</h3>
      <p>Each added rate can vary independently in either direction. A blank limit leaves the state unmonitored. Zero requires no deviation.</p>
      <p>Rates describe a change from the nominal model. They do not change its equations or simulation inputs.</p>
      {!!missing?.length&&<p role="alert">These states no longer exist and will be omitted on preview. {missing.map(x=>x.state).join(", ")}</p>}
      <Pages rows={s.states} count={8} unit="load rows" show={states=>states.map(({id:i,name,unit:u,path})=>
        <div className="pg-edit" key={i}><div><b>{path}</b><small>{name}</small></div>
          <Field label={"Rate "+(i+1)+" · "+(u||"1")+"/"+unit} type="number" value={rows[i].rate} min="0"
            disabled={busy} onChange={e=>edit(i,{rate:e.target.value})}/>
          <Field label={"Limit "+(i+1)+" · "+(u||"1")} type="number" value={rows[i].limit} min="0" placeholder="Optional"
            disabled={busy} onChange={e=>edit(i,{limit:e.target.value})}/>
        </div>)}/>
    </div>
    <div className="st-block">
      <h3>Changes to test · {options.length} / 12</h3>
      <p>Choose a setting and the furthest value to try. Each change is tested separately. It may reduce links or increase drainage in one state equation.</p>
      {options.map(({path,to},i)=><div className="pg-edit" key={path}>
        <div><b>{path}</b><small>Current {s.controls.find(x=>x[0]===path)?.[1]??"missing"}</small></div>
        <Field type="number" label={"Endpoint "+(i+1)} value={to} disabled={busy}
          onChange={e=>design(options.map((v,j)=>i===j?{...v,to:e.target.value}:v))}/>
        <Action onClick={()=>design(options.filter((_,j)=>i!==j))} disabled={busy} aria-label={"Remove "+path}>Remove</Action>
      </div>)}
      {next&&options.length<12&&<div className="pg-edit">
        <Menu label="Setting" value={next[0]} choose={select} disabled={busy}
          options={choices.map(([path,val])=>({value:path,label:path+" · "+val}))}/>
        <Field type="number" label="New endpoint" value={end} disabled={busy} onChange={e=>change(e.target.value)}/>
        <Action disabled={busy||end===""||Number(end)===next[1]} onClick={()=>{
          design([...options,{path:next[0],to:end}]);select("");change("0");}}>Add test</Action>
      </div>}
      {error&&<p role="alert">{error}</p>}
      <div className="st-actions pg-actions">
        {plan&&<Action onClick={cancel}>Cancel</Action>}
        <Action primary onClick={submit} disabled={busy}>Preview loads</Action>
      </div>
    </div>
  </section>;
}
