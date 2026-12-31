import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {prettyUnit} from "@/domain/studio/evaluate";
import type {Report} from "@/domain/studio/scale/receipt";
import type {Request} from "@/domain/studio/scale/plan";
import {Field,Menu,toggleList} from "../controls";
import {amount} from "./profiles";

export type Run=(request:Request)=>void;
const inputs=["Limits","Budget","Readings"] as const;

export function Inputs({s,run,busy}:{s:Report;run:Run;busy:boolean}){
  const [tab,choose]=useState<typeof inputs[number]>(s.investment?"Budget":!s.pools.length||s.quote.observed?"Readings":"Limits");
  const [caps,cap]=useState(()=>s.pools.map(p=>String(p.proposed)));
  const [prices,price]=useState(()=>s.pools.map((p,i)=>String(s.investment?.price[i]??1)));
  const [budget,spend]=useState(String(s.request.budget??20));
  const [values,edit]=useState<Record<string,string>>(()=>Object.fromEntries(
    Object.entries(s.request.observed??{}).map(([k,v])=>[k,String(v)])));
  const free=s.signals.filter(v=>!Object.hasOwn(values,v.path));
  const [path,pick]=useState(free[0]?.path??"");
  const sensor=free.find(t=>t.path===path)??free[0];
  const whole=(x:string,max:number,minimum=0)=>!!x.trim()&&Number.isSafeInteger(Number(x))&&Number(x)>=minimum&&Number(x)<=max;
  const valid=tab==="Limits"?caps.every(v=>whole(v,2147483647)):
    tab==="Budget"?prices.every(p=>whole(p,1000000,1))&&whole(budget,1000000000):
    Object.values(values).every(v=>v.trim()&&Number.isFinite(Number(v)));
  function apply(){
    if(busy||!valid)return;
    if(tab==="Readings"){
      const q={...s.request};
      delete q.trace;delete q.panel;
      if(!Object.keys(values).length)delete q.observed;
      else q.observed=Object.fromEntries(Object.entries(values).map(([k,v])=>[k,Number(v)]));
      run(q);return;
    }
    const numbers=(v:string[])=>Object.fromEntries(s.pools.map((p,i)=>[p.id,Number(v[i])]));
    const request:Request=tab==="Budget"?{prices:numbers(prices),budget:Number(budget)}:{limits:numbers(caps)};
    if(s.request.observed)request.observed=s.request.observed;
    if(s.request.drivers)request.drivers=s.request.drivers;
    run(request);
  }
  return <div className="st-block rg-inputs">
    <div className="pg-line">
      <h3>Compare conditions</h3>
      {(s.changed||s.investment||s.quote.observed>0)&&<Action disabled={busy} onClick={()=>run({})}>Reset study</Action>}
    </div>
    {!!s.pools.length&&toggleList(inputs,tab,choose,"Condition")}
    {tab==="Limits"?<>
      <small>Set the available capacity in each pool. Compare against the original model.</small>
      <div className="rg-edit">{s.pools.map((p,i)=><Field key={p.id} label={p.name} help={"Current "+amount(p.limit)+" "+prettyUnit(p.unit)}
        type="number" min="0" step="1" value={caps[i]} onChange={e=>cap(caps.map((v,j)=>j===i?e.target.value:v))}/>)}</div>
    </>:tab==="Budget"?<>
      <small>Maximize the number of combinations that fit. Prices are per extra unit and must be positive integers.</small>
      <Field label="Available budget" type="number" min="0" step="1" value={budget} onChange={e=>spend(e.target.value)}/>
      <div className="rg-edit">{s.pools.map((p,i)=><Field key={p.id} label={p.name+" price"} help={"Per "+prettyUnit(p.unit)} type="number"
        min="1" step="1" value={prices[i]} onChange={e=>price(prices.map((v,j)=>j===i?e.target.value:v))}/>)}</div>
    </>:<>
      <small>Unspecified readings remain open. Keep only the loads consistent with your readings and their stated errors.</small>
      {sensor&&<div className="rg-signal">
        <Menu label="Sensor" options={free.map(p=>({label:p.path,value:p.path}))} value={sensor.path} choose={pick}/>
        <Action onClick={()=>edit({...values,[sensor.path]:String(sensor.nominal)})}>Add reading</Action>
      </div>}
      {Object.entries(values).map(([k,v])=>{
        const t=s.signals.find(q=>q.path===k)!;
        return <div key={k} className="rg-signal">
          <Field label={k} help={"± "+t.error+" "+prettyUnit(t.unit)} type="number" step="any" value={v} onChange={e=>edit({...values,[k]:e.target.value})}/>
          <Action onClick={()=>{const next={...values};delete next[k];edit(next);pick(k);}} aria-label={"Remove "+k}>Remove</Action>
        </div>;
      })}
      {s.signals.length?<Action onClick={()=>edit({})}>Clear inputs</Action>:<small>No sensors in these rules.</small>}
    </>}
    {!valid&&<small role="alert">Check the amounts and units before comparing.</small>}
    <div className="pg-line"><small>{s.quote.observed?s.quote.observed+(s.quote.observed===1?" reading in effect":" readings in effect"):s.coupling?"Shared conditions":"All declared loads"}</small>
      <Action primary disabled={busy||!valid} onClick={apply}>{tab==="Limits"?"Compare limits":tab==="Budget"?"Allocate budget":"Filter loads"}</Action></div>
  </div>;
}
