"use client";
import {useState} from "react";
import {Action,Filter} from "@/components/cloud/ui";
import {Select} from "@/components/ui/select";
import {Input} from "@/components/ui/input";
import {
  candidateEdits,defaultMenu,enabledChecks,titles,type Menu,type Criterion,type Group
} from "@/domain/studio/merge/alternatives";
import type {Sheet} from "./worker";
import type {Controller} from "./use-merge";
import {Pages} from "./shared";

const meaning:Record<Criterion,string>={
  capacity:"Fit all shared resource pools.",
  settings:"Preserve settings in the installed instances.",
  events:"Preserve allowed sequences across both drafts.",
  signals:"Check each response at both step sizes.",
  targets:"Keep original targets and pass the combined tests."
};
export const label=(path:string[])=>path.slice(path[0]==="definitions"?1:0).join(" › ");
const id=(n:number)=>"G"+(n+1);

function move(groups:Group[],key:string,where:string){
  const out=groups.map((g,i)=>{
    const edits=g.edits.filter(k=>k!==key);
    if(where===id(i))edits.push(key);
    return {...g,edits};
  }).filter(g=>g.edits.length);
  if(where==="Own")out.push({edits:[key],cost:1});
  return out;
}
export function Costs({sheet:s,controller:c,back}:{sheet:Sheet;controller:Controller;back:()=>void}){
  const r=s.outcome!;
  const [menu,change]=useState<Menu>(()=>s.study?.menu??defaultMenu(s.rows,r));
  const [find,search]=useState("");
  const {groups,checks}=menu;
  const entries=candidateEdits(s.rows),tests=enabledChecks(r);
  if(!tests.length)return <p className="st-block">Add a shared limit, a state machine or a measurement before testing alternatives.</p>;
  const rows=entries.filter(x=>[x.id,...x.path].join(" ").toLowerCase().includes(find.trim().toLowerCase()));
  const locked=entries.length-groups.reduce((n,g)=>n+g.edits.length,0);
  const invalid=groups.some(g=>!Number.isSafeInteger(g.cost)||g.cost<1||g.cost>1e6);
  const {books,picks,scenario}=s.file;
  const same=s.study&&JSON.stringify(s.study.menu)===JSON.stringify(menu);
  const start=()=>{if(same)back();else void c.run({books,picks,scenario,search:menu});};
  return <>
    <div className="rv-tools">
      <div className="rv-item"><strong>Find compatible changes</strong>
        <small>Choose which edits can be withdrawn together. Pay the cost of each withdrawn group once.</small>
      </div>
      <div className="st-actions">
        {s.study&&<Action disabled={c.busy} onClick={back}>Cancel</Action>}
        <Action disabled={c.busy||!checks.length||invalid} primary onClick={start}>
          {same?"Show results":"Test "+(1<<groups.length)+" "+(groups.length?"combinations":"combination")}
        </Action>
      </div>
    </div>
    <div className="rv-dual">
      <section>
        <div className="rv-row rv-wrap"><h3>Changes</h3><span>{groups.length} of 8 groups · {locked} locked</span></div>
        {entries.length>8&&<div className="rv-row rv-filter"><Filter label="Filter active edits" value={find} change={search}/></div>}
        <div className="rv-cost rv-cost-title"><span>Field</span><span>Group</span><span>Cost</span></div>
        {!rows.length&&<p className="st-block">No matching changes.</p>}
        <Pages key={find} rows={rows} unit="active changes" count={9} show={list=>list.map(row=>{
          const i=groups.findIndex(g=>g.edits.includes(row.id)),g=groups[i];
          const ids=groups.flatMap((v,j)=>v.edits.length<32||i===j?[id(j)]:[]);
          const options=["Locked",...ids,...(groups.length<8&&(!g||g.edits.length>1)?["Own"]:[])];
          const primary=g?.edits[0]===row.id;
          return <div key={row.id} className="rv-cost" data-edit={row.id}>
            <div className="rv-item"><strong>{label(row.path)}</strong>
              <small>{row.id} · {row.choice??row.action}{g&&g.edits.length>1?" · "+g.edits.length+" linked":""}</small></div>
            <div className="rv-field"><small>Group</small><Select size="sm" options={options.map(value=>({value,label:value==="Own"?"New group":value}))}
              aria-label={"Group for "+row.id} value={g?id(i):"Locked"} disabled={c.busy}
              onValueChange={to=>{if(to!==id(i))change({...menu,groups:move(groups,row.id,to)});}}/></div>
            <div className="rv-field"><small>Cost</small>{primary?<Input type="number" aria-label={"Cost for "+id(i)} density="compact" min={1} max={1e6} step={1}
              value={g.cost||""} disabled={c.busy} onChange={e=>change({...menu,groups:groups.map((x,j)=>
                i===j?{...x,cost:Number(e.target.value)}:x)})}/>:<span>{g?"With "+g.edits[0]:"—"}</span>}</div>
          </div>;
        })}/>
        {invalid&&<p role="alert" className="st-block">Set each cost to a whole number between 1 and 1,000,000.</p>}
      </section>
      <section className="rv-side">
        <div className="rv-row"><h3>Required checks</h3><span>{checks.length} of {tests.length}</span></div>
        {tests.map(t=><label key={t} className="rv-row rv-ack">
          <span className="rv-item"><strong>{titles[t]}</strong><small>{meaning[t]}</small></span>
          <Input type="checkbox" density="compact" checked={checks.includes(t)} disabled={c.busy}
            aria-label={titles[t]} onChange={()=>change({...menu,checks:tests.filter(k=>k===t?!checks.includes(k):checks.includes(k))})}/>
        </label>)}
        <div className="st-block st-list">
          <p>Each withdrawal restores the base field on both drafts and on the combined version. Locked fields keep the current decision.</p>
          <p>Checks compare the remaining requests. A proposal goes back through review against the original drafts before saving.</p>
          <div className="st-actions">
            <Action disabled={c.busy} onClick={()=>change(defaultMenu(s.rows,r))}>Use defaults</Action>
            <Action disabled={c.busy||!groups.length} onClick={()=>change({...menu,groups:[]})}>Lock all</Action>
          </div>
        </div>
      </section>
    </div>
  </>;
}
