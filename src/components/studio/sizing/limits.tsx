"use client";
import {Input} from "@/components/ui/input";
import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import type {Boundary,Line,Summary} from "@/domain/studio/sizing/solve";
import {count,type Setup} from "./config";
import {target} from "./hierarchy";
import {Field,Menu} from "../controls";

type Focus={b:Boundary;l:Line};
export function Limits({summary,setup,path,apply}:{summary:Summary;setup:Setup;path:string;apply:(v:Setup)=>void}){
  const options=summary.boundaries.flatMap(b=>b.limits.map(l=>({b,l})));
  const [id,choose]=useState(String(Math.max(0,options.findIndex(x=>x.b.path===path))));
  const fields=setup.policy.fields;
  if(!options.length)return <p>Set a local minimum or maximum in Rules to test a limit.</p>;
  return <div className="sz-pane st-list">
    <Menu label="Limit to inspect" value={id} choose={choose} options={options.map(({b,l},i)=>({
      value:String(i),label:(b.path||"Whole system")+" / "+fields[l.index].id+" "+target(l)+" "+fields[l.index].unit
    }))}/>
    <LineDetail key={id} focus={options[Number(id)]} setup={setup} apply={apply}/>
  </div>;
}

function LineDetail({focus:{b,l},setup,apply}:{focus:Focus;setup:Setup;apply:(v:Setup)=>void}){
  const axis=setup.policy.fields[l.index];
  const [min,setMin]=useState(String(l.min??""));
  const [max,setMax]=useState(String(l.max??""));
  const lower=l.min!==undefined;
  const two=lower&&l.max!==undefined;
  const proposed=Number(lower?min:max);
  const valid=(l.min===undefined||min!==""&&Number.isSafeInteger(Number(min))&&Number(min)>=0)&&
    (l.max===undefined||max!==""&&Number.isSafeInteger(Number(max))&&Number(max)>=0)&&(!two||Number(min)<=Number(max));
  const dirty=lower&&min!==String(l.min)||l.max!==undefined&&max!==String(l.max);
  const selected=l.thresholds.filter(t=>lower?t.value>=proposed:t.value<=proposed).length-1;
  const chosen=l.thresholds[selected];
  const exact=l.levels===l.thresholds.length||chosen?.value===proposed;
  function change(value:number){
    (lower?setMin:setMax)(String(value));
  }
  function use(){
    if(!valid||!dirty)return;
    const policy=structuredClone(setup.policy);
    const rule=policy.rules.find(r=>r.path===b.path&&r.field===axis.id)!;
    if(l.min!==undefined)rule.min=Number(min);
    if(l.max!==undefined)rule.max=Number(max);
    apply({...setup,policy});
  }
  return <>
    <div className="sz-threshold">
      <div className="st-strip">
        <h3>{b.path?"Local sensitivity":"Whole system sensitivity"}</h3>
        <span>{axis.unit}</span>
      </div>
      <p>{count(l.eligible)} combinations meet the other rules {b.path?"at "+b.path+" and below":"across this system"}.
        {b.path?" Parent constraints apply after this check.":""}</p>
      {l.lowest!==undefined&&l.highest!==undefined?<p>Attainable values run from <strong>{count(l.lowest)}</strong> to <strong>{count(l.highest)}</strong> {axis.unit}.</p>:
        <p>Resolve the other limiting rules or child failures before changing this one.</p>}
      {!two&&l.thresholds.length>0&&<>
        <div className="sz-outcomes" aria-live="polite">
          <span><small>Feasible at proposed limit</small>
            <strong data-feasible>{valid&&exact?count(chosen?.ways??0):"Recalculate"}</strong></span>
          <span><small>Minimum cost</small><strong>{valid&&exact&&chosen?count(chosen.minimum):"—"}</strong></span>
        </div>
        <Input density="compact" type="range" aria-label="Attainable limit" min={0} max={l.thresholds.length-1}
          value={Math.max(0,selected)} aria-valuetext={chosen?count(chosen.value)+" "+axis.unit:"Outside available levels"}
          onChange={e=>change(l.thresholds[Number(e.target.value)].value)}/>
        <div className="st-strip sz-scale"><span>{count(l.thresholds[0].value)}</span>
          <small>{l.thresholds.length===l.levels?"All "+count(l.levels)+" levels":count(l.thresholds.length)+" of "+count(l.levels)+" levels"}</small>
          <span>{count(l.thresholds.at(-1)!.value)}</span></div>
        <div className="st-strip sz-presets"><Action onClick={()=>change(l.thresholds[0].value)}>Tightest feasible</Action>
          <Action onClick={()=>change((lower?l.min:l.max)!)}>Current limit</Action>
          <Action onClick={()=>change(l.thresholds.at(-1)!.value)}>Full range</Action></div>
      </>}
    </div>
    <div className="st-strip sz-bound">
      {l.min!==undefined&&<Field label={"Minimum ("+axis.unit+")"} type="number" step={1} min={0} value={min} onChange={e=>setMin(e.target.value)}/>}
      {l.max!==undefined&&<Field label={"Maximum ("+axis.unit+")"} type="number" step={1} min={0} value={max} onChange={e=>setMax(e.target.value)}/>}
      <Action primary disabled={!dirty||!valid} onClick={use}>Recalculate</Action>
    </div>
    {!valid&&<p role="alert">Use ordered, nonnegative whole numbers.</p>}
    <small>Recalculation updates this study’s rules. It does not change the model’s resource limits or earlier experiments.</small>
  </>;
}
