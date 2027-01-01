"use client";

import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { SurfaceButton } from "@/components/ui/button";
import { assessEnvelope, proObligations, resources, type Basis, type Envelope, type Resource } from "@/domain/cloud/envelope";
import type { Hierarchy } from "@/domain/cloud/hierarchy";
import type { Plan } from "@/domain/cloud/plan";
import { Action, Modes, Notice, Section } from "./ui";
import "./envelope.css";

const title:Record<Resource,string> = {budgetMicros:"Budget",leases:"Leases",reviews:"Reviews",actions:"External"};
const label:Record<Resource,string> = {budgetMicros:"Budget limit in USD",leases:"Lease limit",reviews:"Review limit",actions:"External action limit"};
const max={leases:1024,reviews:128,actions:128};
const usd=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:6});
const units=(key:Resource,n:number) => key==="budgetMicros" ? usd.format(n/1e6) : String(n);
type Entries=Partial<Record<Resource,string>>;

function read(entries:Entries,budget:number):{options:Envelope;issue?:Resource} {
  const options:Envelope={};
  for(const key of resources) {
    const text=entries[key]?.trim();
    if(!text) continue;
    if(key==="budgetMicros") {
      if(!/^(?:[0-9]+(?:\.[0-9]{0,6})?|\.[0-9]{1,6})$/.test(text)) return {options,issue:key};
      const [whole,fraction=""]=text.split(".");
      const amount=Number(whole)*1e6+Number(fraction.padEnd(6,"0"));
      if(amount>budget) return {options,issue:key};
      options[key]=amount;
    } else {
      if(!/^\d+$/.test(text) || Number(text)>max[key]) return {options,issue:key};
      options[key]=Number(text);
    }
  }
  return {options};
}

type Props = {plan:Plan; hierarchy?:Hierarchy; version?:string; pick:(id:string)=>void};
export function EnvelopeCheck({plan,hierarchy,version,pick}:Props) {
  const [entries,setEntries]=useState<Entries>({});
  const [basis,change]=useState<Basis>("reserve");
  const [selected,select]=useState<number>();
  const [message,explain]=useState("");
  const budget=plan.policy.budgetMicros;
  const {options,issue}=useMemo(()=>read(entries,budget),[entries,budget]);
  const result=useMemo(()=>{
    try { return {data:assessEnvelope(plan,hierarchy,options)}; }
    catch(e) { return {error:e instanceof Error?e.message:"Check the active routes."}; }
  },[plan,hierarchy,options]);
  if(!result.data) return <div className="cloud-pad"><Notice>{result.error}</Notice></div>;
  const {paths,total,first,funded,limits}=result.data;
  const candidate=paths.find(p=>p.path===selected) ?? paths.find(p=>!p.initial.ok) ?? paths.find(p=>!p.reserve.ok) ?? paths[0];
  const route=candidate[basis];
  const failed=route.checks.filter(c=>!c.fits);
  const reset=()=>{
    setEntries({});
    select(undefined);
    explain("");
  };
  const download=()=>{
    if(!version||issue) return;
    try {
      const file=proObligations(plan,version,options,candidate.path,basis);
      const link=document.createElement("a");
      const url=URL.createObjectURL(new Blob([JSON.stringify(file,null,2)],{type:"application/json"}));
      link.href=url;
      link.download=file.case+".json";
      link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    } catch(e) { explain(e instanceof Error?e.message:"Could not prepare the file."); }
  };
  return <div className="envelope">
    <div className="env-head">
      <h3>Route limits</h3>
      <div className="cloud-actions">
        <Action disabled={!Object.keys(entries).length && selected===undefined} onClick={reset}>Reset</Action>
        {version && <Action disabled={!!issue} onClick={download}>Export for Systems Pro</Action>}
      </div>
    </div>
    <div className="env-note">Test a tighter budget or add limits for a single project. Changes here only affect this check.</div>
    <div className="env-inputs">
      {resources.map(k=><label className="cloud-field" key={k}>
        <span>{k==="budgetMicros"?"Budget (USD)":k==="actions"?"External actions":title[k]}</span>
        <Input density="compact" type="text" inputMode={k==="budgetMicros"?"decimal":"numeric"} maxLength={24}
          placeholder={k==="budgetMicros"?String(budget/1e6):"No limit"} aria-label={label[k]} aria-invalid={k===issue}
          value={entries[k]??""} onChange={e=>{setEntries({...entries,[k]:e.target.value});explain("");}} />
      </label>)}
    </div>
    {issue ? <div className="cloud-pad"><Notice>{issue==="budgetMicros" ?
      "Enter a budget from $0 to "+units(issue,budget)+" with up to six decimal places." :
      "Enter a whole number from 0 to "+max[issue]+" for "+title[issue].toLowerCase()+"."}</Notice></div> : <>
      <div className="env-summary" role="status">
        <span>First pass <strong>{first} / {total}</strong></span>
        <span>Full reserve <strong>{funded} / {total}</strong></span>
      </div>
      <div className="env-head">
        {total>1?<Select size="sm" aria-label="Check path" value={String(candidate.path)}
          options={paths.map(p=>({value:String(p.path),label:p.path+" / "+p.decisions.map(d=>d.route).join(" → ")+
            (p.reserve.ok?"":" / "+(p.initial.ok?"Reserve short":"Over limit"))}))}
          onValueChange={n=>select(Number(n))}/> : <small>1 path · {candidate.tasks} active tasks</small>}
        <Modes label="Test cost basis" choices={[[ "initial","First pass" ],[ "reserve","Full reserve" ]]} value={basis} onSelect={change} />
      </div>
      <div className="env-resources" role="group" aria-label="Path demand">
        <div className="env-row env-label"><span>Resource</span><span>Demand</span><span>Limit</span><span>Remaining</span></div>
        {resources.map(k=>{
          const amount=route.total[k],limit=limits[k];
          const over=limit!==undefined && amount>limit;
          return <div className="env-row" key={k} data-excess={over}>
            <div>{title[k]}{limit!==undefined && <div className="env-track">
              <div style={{width:(amount ? limit ? Math.min(100,100*amount/limit) : 100 : 0)+"%"}} />
            </div>}</div>
            <span>{units(k,amount)}</span><span>{limit===undefined ? "—" : units(k,limit)}</span>
            <span>{limit===undefined ? "—" : units(k,limit-amount)}</span>
          </div>;
        })}
      </div>
      {route.ok?<p className="env-note">The selected path fits the limits shown. Check timing and answer quality separately.</p>:
        <div className="env-conflict">
          <h3>{route.jointOnly?"Each exit fits alone. Their combined demand exceeds a limit.":"The selected path exceeds a limit."}</h3>
          <p>These tasks exceed the limit even on their own. Select a task to inspect it.</p>
        </div>}
      {failed.map(c=><Section key={c.resource} title={title[c.resource]+" short by "+units(c.resource,-c.margin)}>
        <ol className="env-causes">
          {c.witness?.contributors.map(v=><li key={v.task}>
            <div>
              <SurfaceButton surface="link" type="button" onClick={()=>pick(v.task)}>{plan.tasks.find(t=>t.id===v.task)?.title}</SurfaceButton>
              <small className="block">{v.path ? v.path+" / ":""}{v.task}</small>
            </div>
            <span>{units(c.resource,v.amount)}</span>
          </li>)}
        </ol>
      </Section>)}
      <div className="env-note">
        <p>{basis==="initial"?"First pass uses each task’s price ceiling with no retries and the fewest votes for agreement.":
          "Full reserve includes every allowed failure and vote at its price ceiling."} One lease covers one attempt by an agent or workflow. Each human decision counts as one review with no project charge.</p>
        <p>{route.checks.every(c=>c.engine==="pion-wasm") ? "Pion and the independent integer sum agree." :
          "The integer check covers all limits. Some values use TypeScript only."} Checks exclude billing outside Fabric1 and any manual reconciliation.</p>
        {version && <p>The export contains this path, basis, version ID, numbered dependencies and limits. It omits names, instructions and task results.</p>}
        <Notice>{message}</Notice>
      </div>
    </>}
  </div>;
}
