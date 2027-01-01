import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {prettyUnit} from "@/domain/studio/evaluate";
import {channels,match,readings,sample,type Decision} from "@/domain/studio/modes/study";
import {Field,Menu} from "../controls";
import {reading} from "../context";
import {state,loadName,type Pick} from "./matrix";

export function Checks({s,r,choose}:Pick){
  const [against,compare]=useState(r.alternative??r.conflicts[0]??"");
  const other=s.rows.find(t=>t.id===against);
  const points=readings(s,r);
  const head=r.confidence==="conditional"?"Checks pass, but some readings also fit a blocked case.":
    r.confidence==="partial"?"This case passes. Other pages may still contain a conflict.":
    r.confidence==="clear"?"All checks pass. No reading from this case overlaps a blocked case.":
    r.issue??"A completed check is missing.";
  const jump=(id:string)=>choose(s.rows.find(v=>v.id===id)!);
  return <div className="im-result">
    <div className="st-block">
      <div className="pg-line"><h3>Combination #{r.id}</h3>
        <b data-mark={r.confidence}>{state(r)}</b>
      </div>
      <p>{head}</p>
      <div className="im-caption"><span>{r.checks} checks · both steps</span>
        {r.definitions&&<span>{r.definitions} definitions</span>}</div>
      {r.status!=="invalid"&&<small>{r.localFailures.every(n=>!n)&&r.otherFailures?
        "No local measurement misses. Check the enclosing system and shared limits.":
        r.misses+" flags across both simulations."}</small>}
      {r.conflicts.length>0&&<div className="im-jump">
        <span>Also possible</span>
        {r.conflicts.slice(0,5).map(id=><Action key={id} onClick={()=>jump(id)}>#{id}</Action>)}
        {r.conflicts.length>5&&<small>+{r.conflicts.length-5} cases</small>}
      </div>}
      {r.alternative&&<div className="pg-line im-alt"><small>Nearest clear load combination</small>
        <Action onClick={()=>jump(r.alternative!)}>Inspect #{r.alternative}</Action></div>}
    </div>
    <div className="st-block im-compare">
      <div className="pg-line">
        <h3>Measurements</h3>
        <Menu label="Compare with" options={[{value:"none",label:"No comparison"},
          ...s.rows.filter(v=>v.id!==r.id).map(t=>({value:t.id,label:"#"+t.id+" · "+state(t)}))]}
          value={other?.id??"none"} choose={id=>compare(id)}/>
      </div>
      <small>Original step / half step</small>
      {points.map((p,j)=>{
        const goal=p.min!==undefined&&p.max!==undefined?reading(p.min,p.unit)+" – "+reading(p.max,p.unit):
          p.max!==undefined?"≤ "+reading(p.max,p.unit):p.min!==undefined?"≥ "+reading(p.min,p.unit):"";
        const format=(z:Decision)=>z.data[j]?z.data[j].map(n=>reading(n,p.unit)).join(" / "):"No result";
        return <div className="im-point" key={p.index}>
          <span>{p.scope?p.scope+" · ":""}{p.name}<small>{goal}</small></span>
          <div><span data-mark={p.pass===false?"blocked":undefined}>{format(r)}</span>
            {other&&<small>#{other.id} · {format(other)}</small>}</div>
        </div>;
      })}
      {!points.length&&<p>No measurements to show for this combination.</p>}
    </div>
  </div>;
}

function find(s:Pick["s"],v:Record<string,string>){
  const entries=Object.entries(v);
  if(entries.some(([,x])=>!x.trim()||!Number.isFinite(Number(x))))return;
  return match(s,Object.fromEntries(entries.map(([k,z])=>[k,Number(z)])));
}
export function Reader({s,r,choose}:Pick){
  const [values,set]=useState(()=>Object.fromEntries(Object.entries(sample(s,r)).map(([k,x])=>[k,String(x)])));
  const inputs=channels(s);
  const result=find(s,values);
  const status=!result?"Enter every reading":result.status==="partial"?"Partial study · no decision":
    result.status==="outside"?"Outside the tested ranges":
    result.status==="hold"?"Hold · "+result.failures.length+" possible blocked":
    "Matched · layouts "+result.layouts!.map(v=>"#"+v).join(" / ");
  return <div className="im-observe st-block">
    <h3>Try the installed readings</h3>
    <small>Only the declared cases and errors are covered. Unseen conditions may give the same readings.</small>
    {!!inputs.length&&<div className="im-pair">
      {inputs.map(v=><Field key={v.path} label={v.path} help={"± "+v.tolerance+" "+prettyUnit(v.unit)}
        type="number" value={values[v.path]} onChange={e=>set({...values,[v.path]:e.target.value})}/>)}
    </div>}
    <div className="im-reading" role="status">
      <b data-mark={result?.layouts?"clear":"conditional"}>{status}</b>
      {result&&result.possible.length>0&&<small>Possible cases · {result.possible.map(v=>"#"+v).join(", ")}</small>}
    </div>
    {result?.failures[0]&&<Action onClick={()=>choose(s.rows.find(v=>v.id===result.failures[0])!)}>Inspect blocked #{result.failures[0]}</Action>}
  </div>;
}
