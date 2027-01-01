"use client";

import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {Action} from "../../cloud/ui";
import type {ProtectionStudy} from "@/domain/studio/separation/plans";
import type {Evidence} from "@/domain/studio/separation/protect";

export function lossPrice(e?:Evidence){
  if(!e)return "—";
  if(e.proof==="survivor")return "Survives";
  if(e.lower===null||e.upper===null)return "Unknown";
  return e.lower===e.upper?String(e.lower):e.lower+"–"+e.upper;
}
export function spend({plan:p}:ProtectionStudy){
  return p.status==="impossible"?"Impossible":p.status==="unknown"?"Unknown":p.status==="bounded"?p.lower+"–"+p.upper:String(p.upper);
}
export type Target={kind:"route"|"loss"|"control";id:number};
type Props={x:ProtectionStudy;focus:Target;choose:(v:Target)=>void};
function Address({value}:{value:string}){
  return <>{value.split(".").map((part,i)=><span key={i}>{i>0&&<>.<wbr/></>}{part}</span>)}</>;
}
function Routes({x,focus,choose}:Props){
  const {pairs,plan}=x;
  return <div className="px-scroll" tabIndex={0} aria-label="Route outcomes">
    <table>
      <thead><tr><th scope="col">Required path</th><th scope="col">Tolerance</th><th scope="col">Before</th><th scope="col">After</th></tr></thead>
      <tbody>{pairs.map(({focus:from,to,tolerance},i)=>{
        const picked=focus.kind==="route"&&i===focus.id;
        return <tr key={i} data-duty={i} data-focused={picked}>
          <th scope="row"><SurfaceButton surface="routeEvent" aria-pressed={picked}
            onClick={()=>choose({kind:"route",id:i})}>
            <span><Address value={from}/> → <Address value={to}/></span>
          </SurfaceButton></th>
          <td>{tolerance}</td>
          <td aria-label={plan.before[i].verdict+" · "+lossPrice(plan.before[i])} data-result={plan.before[i].verdict}>{lossPrice(plan.before[i])}</td>
          <td aria-label={plan.after[i]?plan.after[i].verdict+" · "+lossPrice(plan.after[i]):"No verified plan"} data-result={plan.after[i]?.verdict}>{lossPrice(plan.after[i])}</td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}
export function ControlMatrix(props:Props){
  const {x,focus,choose}=props;
  const {problem,selected,plan,used}=x;
  const [offset,move]=useState(0);
  const [query,find]=useState("");
  const [show,narrow]=useState("all");
  const rows=problem.controls.map((v,i)=>({...v,id:i})).filter(v=>
    (show==="all"||show==="chosen"&&selected.has(v.id)||v.state===show)&&v.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b)=>Number(selected.has(b.id))-Number(selected.has(a.id))||a.id-b.id);
  const n=plan.obstacles.length;
  const first=Math.min(offset,Math.max(0,n-6));
  const cols=Array.from({length:Math.min(n,6)},(_,i)=>first+i);
  return <section className="sx-chart cx-table px-table" aria-label="Protection comparison">
    <div className="sx-graphic" tabIndex={0} aria-label="Protection evidence">
      <Routes {...props}/>
      <small className="cx-key">Before and after show the least loss cost that breaks a route. Required controls count in both. A higher cost is better.</small>
      <div className="cx-toolbar">
        <Input density="compact" type="search" value={query} onChange={e=>find(e.target.value)} aria-label="Filter controls" placeholder="Filter controls"/>
        <Select size="sm" aria-label="Control list" value={show}
          onValueChange={choice=>narrow(choice)}
          options={[
            {value:"all",label:"All controls"},{value:"chosen",label:"In the plan"},
            {value:"required",label:"Required"},{value:"excluded",label:"Excluded"}
          ]} />
        <small>{rows.length} of {problem.controls.length}</small>
        {n>6&&<div className="sx-actions">
          <Action aria-label="Previous losses" disabled={!first} onClick={()=>move(Math.max(0,first-6))}>←</Action>
          <small>{first+1}–{first+6} of {n}</small>
          <Action aria-label="Next losses" disabled={first+6>=n} onClick={()=>move(first+6)}>→</Action>
        </div>}
      </div>
      <div className="px-scroll px-losses" tabIndex={0} aria-label="Controls by loss">
        <table>
          <thead><tr><th scope="col">Control</th><th scope="col">Cost</th><th scope="col">Charge</th>
            {cols.map(i=><th scope="col" key={i}><SurfaceButton surface="protectionLoss" aria-label={"Loss "+(i+1)} aria-pressed={focus.kind==="loss"&&focus.id===i}
              onClick={()=>choose({kind:"loss",id:i})}><span className="px-word">Loss </span><span className="px-code">L</span>{i+1}</SurfaceButton></th>)}</tr></thead>
          <tbody>{rows.map(({id,name,cost,state})=>{
            const picked=focus.kind==="control"&&focus.id===id;
            return <tr key={id} data-control={id} data-chosen={selected.has(id)} data-focused={picked} data-excluded={state==="excluded"}>
              <th scope="row"><SurfaceButton surface="routeEvent" aria-pressed={picked} onClick={()=>choose({kind:"control",id})}>
                <span>{name}</span>
                {state!=="available"?<small>{state==="required"?"Required":"Excluded"}</small>:selected.has(id)?<small>Chosen</small>:null}
              </SurfaceButton></th>
              <td>{cost}</td>
              <td>{used[id]}</td>
              {cols.map(i=>{
                const hit=plan.obstacles[i].options.includes(id);
                return <td key={i} aria-label={hit?"Addresses loss "+(i+1):"No option for loss "+(i+1)} data-hit={hit} data-current={focus.kind==="loss"&&focus.id===i}>{hit?"●":"–"}</td>;
              })}
            </tr>;
          })}</tbody>
          {n>0&&<tfoot><tr><th scope="row">Loss charges</th><td/><td/>
            {cols.map(i=><td key={i}>{plan.charges[i]}</td>)}
          </tr></tfoot>}
        </table>
      </div>
      {!rows.length&&<p className="cx-none">{!problem.controls.length?"Add controls to test a possible change.":"No matching controls."}</p>}
      <small className="cx-key">{n?"Each dot marks a control that acts on a loss. Choose a loss heading to inspect the crossing.":"No loss witnesses were recorded."}</small>
    </div>
  </section>;
}
