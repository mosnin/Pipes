"use client";

import { useMemo, useState } from "react";
import { SurfaceButton } from "@/components/ui/button";
import { Action } from "@/components/cloud/ui";
import type { Scope } from "@/domain/studio/assemble";
import { parentOf, join, leaf } from "@/domain/studio/format";
import { handles, compatible } from "@/domain/studio/sharing/model";
import { applySharing } from "@/domain/studio/sharing/editing";
import { freeName } from "@/domain/studio/composition";
import { prettyUnit } from "@/domain/studio/evaluate";
import { Field, Menu } from "../controls";
import { useStudio, message, number } from "../context";

function GroupEditor({scope,id}:{scope:Scope;id:string}){
  const {a,update,enter,report}=useStudio();
  const d=scope.definition;
  const path=join(scope.path,id),part=d.parts.find(p=>p.id===id);
  const stock=part?.kind==="stock"?part:undefined;
  const bound=a.sharing?.members.get(path);
  const offered=useMemo(()=>handles(a,scope),[a,scope]);
  const [members,pick]=useState(d.sharedStocks?.find(g=>g.stock===id)?.members??[]);
  const [label,rename]=useState("Shared stock");
  const original=stock?.initial;
  const current=report?.run.series[path]?.[0];
  const literal=original!==undefined&&Number.isFinite(Number(original));
  const [value,set]=useState(literal?original!:"");
  const [issue,warn]=useState("");
  const chosen=offered.filter(h=>members.includes(h.inlet));
  const unit=prettyUnit(stock?.unit??chosen[0]?.unit);
  const choices=offered.filter(h=>!a.sharing?.members.has(h.path)||a.sharing.members.get(h.path)?.via===path);
  const defaults=chosen.map(h=>Number(h.fallback));
  const total=defaults.every(Number.isFinite)?defaults.reduce((n,x)=>n+x,0):undefined;
  const prior=d.sharedStocks?.find(g=>g.stock===id)?.members??[];
  const changed=members.length!==prior.length||members.some(m=>!prior.includes(m))||value!==""&&value!==original;
  function submit(){
    try{
      const draft=applySharing(a,{stock:id,path:scope.path,members,create:stock?undefined:label,
        opening:value!==""&&value!==original?Number(value):undefined});
      update(()=>draft.book,"Updated shared stock at "+path,"Sharing",scope.path);
    }catch(error){warn(message(error));}
  }
  return <>
    {bound&&<div className="ss-note">
      <small>Physical stock</small>
      <SurfaceButton surface="balanceLink" onClick={()=>enter(parentOf(bound.owner),"Sharing")}>{bound.owner}</SurfaceButton>
      <p>Local opening {bound.fallback} {unit} applies when disconnected.</p>
    </div>}
    {!stock&&<Field label="New stock name" value={label} onChange={e=>rename(e.target.value)} maxLength={120}/>}
    {!bound&&<Field label={unit?"Opening · "+unit:"Opening"} type="number" value={value}
      placeholder={original} onChange={e=>{set(e.target.value);warn("");}}
      help={stock&&!literal?"Leave empty to keep the expression "+original+".":undefined}/>}
    <div className="ss-row"><h3>Child ports</h3><small className="ss-end">{members.length} joined</small></div>
    {offered.length?<div className="ss-options">{offered.map(h=>{
      const blocked=!choices.includes(h),on=members.includes(h.inlet);
      const pair=h.inlet+" ↔ "+leaf(h.outlet);
      const note=blocked?"Joined to "+a.sharing?.members.get(h.path)?.via:
        !h.unit?"Declare a unit":stock&&!compatible(stock,h)?"Incompatible units or sign":"";
      return <SurfaceButton key={h.path} surface="stockMember" aria-pressed={on} disabled={!!note&&!on}
        aria-label={"Share "+h.inlet} onClick={()=>{
          pick(on?members.filter(m=>m!==h.inlet):[...members,h.inlet]);warn("");
        }}>
        <span><b>{a.scopes.get(parentOf(h.path))?.name} · {h.name}</b>
          <small>{pair}</small><small>{note||"Standalone "+h.fallback+" "+prettyUnit(h.unit)}</small>
        </span><i aria-hidden="true">{on?"✓":""}</i>
      </SurfaceButton>;
    })}</div>:<p>Expose an inflow and an outflow on a child, both bound to its stock. Give the stock a unit.</p>}
    {chosen.length>0&&<div className="ss-note">
      <div className="ss-row"><span>Separate defaults</span>
        <b className="ss-end">{total===undefined?"Expressions":number(total)+" "+unit}</b></div>
      <div className="ss-row"><span>Shared opening</span><b className="ss-end">{number(bound?current:value!==""?Number(value):current)} {unit}</b></div>
    </div>}
    {(offered.length>0||!!stock)&&<>
      <p>Only the owner holds stock. Disconnecting a child restores its default and can change the total. Other installations keep their definitions.</p>
      <Action primary disabled={!changed||!stock&&(!label.trim()||value===""||!members.length)} onClick={submit}>Apply to draft</Action>
      {issue&&<p role="alert">{issue}</p>}
    </>}
  </>;
}

export function EditStorage({selected,choose}:{selected:string;choose:(path:string)=>void}){
  const {a,scope,enter}=useStudio();
  const target=a.scopes.get(parentOf(selected))??scope;
  const locations=Array.from(a.scopes.values()).filter(s=>s===target||s.children.size||s.definition.parts.some(p=>p.kind==="stock"));
  const stocks=target.definition.parts.filter(p=>p.kind==="stock");
  const id=stocks.find(p=>p.id===leaf(selected))?.id;
  const name=freeName("storage",target.definition.parts.map(p=>p.id));
  return <aside className="ss-edit" aria-label="Edit installed storage">
    <div className="ss-row"><h2>Installation</h2>
      <SurfaceButton surface="balanceLink" onClick={()=>enter(target.path,"Build")}>Edit parts</SurfaceButton></div>
    <Menu label="System" value={target.path||"@"} choose={v=>{
      const s=a.scopes.get(v==="@"?"":v)!;
      choose(join(s.path,s.definition.parts.find(p=>p.kind==="stock")?.id??"@"));
    }} options={locations.map(s=>({value:s.path||"@",label:s.path||s.name}))}/>
    <Menu label="Local stock" value={id??"@"} choose={v=>choose(join(target.path,v))} options={[
      ...stocks.map(p=>({value:p.id,label:p.name+" · "+p.id})),{value:"@",label:"+ New stock"}
    ]}/>
    <GroupEditor key={selected} scope={target} id={id??name}/>
  </aside>;
}
