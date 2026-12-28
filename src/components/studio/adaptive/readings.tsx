"use client";
import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {follow} from "@/domain/studio/adaptive/observe";
import type {Policy} from "@/domain/studio/adaptive/search";
import {Field} from "../controls";
import {fraction} from "../invariance/display";
import {sensorName,testLabel,Window} from "./tree";

type Sample={path:string;value:string;age:string};
const reason={
  "out-of-range":"Outside the instrument range at measurement time.",
  expired:"This reading has expired. Refresh the measurement.",
  "insufficient-time":"The reading would expire before the next update.",
  "no-policy":"A covering policy is required."
};
export function Readings({p,exact}:{p:Policy;exact:boolean}){
  const [samples,set]=useState<Sample[]>([]);
  const [hold,wait]=useState("0");
  const [issue,warn]=useState("");
  const reset=()=>{set([]);wait("0");warn("");};
  const result=(()=>{
    if(!hold.trim()||Number(hold)<0)return;
    try{return follow(p,samples.map(({path,value,age})=>({path,value:Number(value),age:Number(age)})),Number(hold));}
    catch{return;}
  })();
  const next=result?.status==="read"?p.sensors.find(s=>s.path===result.path):undefined;
  const last=result&&p.nodes.find(n=>n.id===result.visited.at(-1));
  return <div className="iv-layout">
    <section>
      <div className="st-strip"><h3>Check an observation</h3><Action onClick={reset}>Start over</Action></div>
      <div className="ac-one"><Field label={"Time needed until next update ("+p.timeUnit+")"} type="number" value={hold} min={0} onChange={e=>wait(e.target.value)}/></div>
      {samples.map((entry,i)=>{
        const s=p.sensors.find(t=>t.path===entry.path)!;
        return <div className="iv-cell" key={entry.path}>
          <span>{sensorName(s)}<small>{entry.value} · Age {entry.age}</small></span>
          <Action onClick={()=>{set(samples.slice(0,i));warn("");}}>Remeasure</Action>
        </div>;
      })}
      {next&&<form key={next.path} className="ac-reader" onSubmit={e=>{
        e.preventDefault();
        const form=new FormData(e.currentTarget);
        const value=String(form.get("value")??""),age=String(form.get("age")??"");
        if(!value.trim()||!age.trim()||!Number.isFinite(Number(value))||!Number.isFinite(Number(age))||Number(age)<0){
          warn("Enter a reading and a nonnegative age.");return;
        }
        warn("");set([...samples,{path:next.path,value,age}]);
      }}>
        <div className="iv-note"><strong>Read {sensorName(next)}</strong><small>{next.path} · Cost {next.cost}</small></div>
        <div className="ac-settings">
          <Field required label="Reading" type="number" name="value" defaultValue={String(next.cuts[0].approx())}/>
          <Field required label={"Age ("+p.timeUnit+")"} type="number" name="age" min={0} defaultValue="0"/>
          <Action primary type="submit">Use reading</Action>
        </div>
      </form>}
      {issue&&<p role="alert" className="iv-warning">{issue}</p>}
      {!result&&<p className="iv-warning">Use a nonnegative interval.</p>}
      {result?.status==="hold"&&<p role="alert" className="iv-warning">Hold · {reason[result.reason]}</p>}
      {result?.status==="modeled"&&<section role="status">
        <div className="iv-cell"><span>Modeled {p.setting.name.toLowerCase()}</span><strong>{fraction(result.command,exact)}</strong></div>
        <div className="iv-cell"><span>Read cost</span><span>{result.cost}</span></div>
        {result.remaining&&<div className="iv-cell"><span>Time left</span><span>{fraction(result.remaining,exact)} {p.timeUnit}</span></div>}
      </section>}
      <p className="iv-note">These readings stay in this view. Ages refer to the same decision time. If the next update would arrive too late, the decision is withheld. No command is sent.</p>
    </section>
    <aside className="iv-side">
      <div className="st-strip"><h3>Decision path</h3></div>
      {result?.visited.map(id=><div className="iv-cell" key={id}><span>{id}</span><span>{testLabel(p,p.nodes.find(n=>n.id===id)!,exact)}</span></div>)}
      {last&&result?.status==="modeled"&&<Window p={p} cell={last.cell} exact={exact}/>}
    </aside>
  </div>;
}
