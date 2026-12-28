"use client";
import {useState} from "react";
import {Textarea} from "@/components/ui/input";
import {Action} from "@/components/cloud/ui";
import {message} from "../context";
import {Field,Head,saveFile} from "../controls";
import {readSetup,type Setup} from "./config";

export function Rules({setup,reset,close,apply}:{setup:Setup;reset:()=>void;close:()=>void;apply:(value:Setup)=>void}){
  const [text,edit]=useState(()=>JSON.stringify(setup,null,2));
  const [draft,update]=useState(setup.policy.rules.map(r=>({min:String(r.min??""),max:String(r.max??"")})));
  const [json,toggle]=useState(false);
  const [issue,warn]=useState("");
  function parse(){
    if(json)return readSetup(JSON.parse(text));
    return readSetup({...setup,policy:{...setup.policy,rules:setup.policy.rules.map((r,i)=>({...r,
      ...(r.min===undefined?{}:{min:draft[i].min===""?NaN:Number(draft[i].min)}),
      ...(r.max===undefined?{}:{max:draft[i].max===""?NaN:Number(draft[i].max)})
    }))}});
  }
  function attempt(fn:(v:Setup)=>void){
    warn("");
    try{fn(parse());}catch(e){warn(message(e));}
  }
  return <>
    <Head title="Sizing rules" detail="Whole numbers only. The root combines the values passed up by its children.">
      <Action onClick={close}>Cancel</Action>
      <Action onClick={()=>attempt(value=>saveFile("sizing-rules.json",JSON.stringify(value,null,2)))}>Download rules</Action>
      <Action primary onClick={()=>attempt(apply)}>Apply rules</Action>
    </Head>
    {issue&&<p className="st-notice" data-error="true" role="alert">{issue}</p>}
    <div className="st-two">
      <div className="st-block st-list">
        <div className="st-strip"><h3>{json?"Policy and cases":"Local and shared limits"}</h3>
          {!json&&<Action onClick={()=>attempt(value=>{edit(JSON.stringify(value,null,2));toggle(true);})}>Edit JSON</Action>}</div>
        {json?<Textarea density="compact" spellCheck={false} value={text} aria-label="Sizing JSON" rows={26}
            onChange={e=>edit(e.target.value)}/>:
          setup.policy.rules.map((r,i)=>(r.min!==undefined||r.max!==undefined)&&
            <div key={i} className="st-strip sz-rule">
              <div><strong>{r.path||"Whole system"}</strong><small>{r.field} · {setup.policy.fields.find(f=>f.id===r.field)?.unit}</small></div>
              {(["min","max"] as const).map(side=>r[side]!==undefined&&
                <Field key={side} label={side==="min"?"Minimum":"Maximum"} aria-label={[(r.path||"Root"),r.field,side].join(" ")}
                  type="number" step={1} min={0} value={draft[i][side]}
                  onChange={e=>update(draft.map((x,j)=>j===i?{...x,[side]:e.target.value}:x))}/>)}
            </div>)}
        <div className="st-strip"><Action onClick={reset}>Restore defaults</Action></div>
      </div>
      <aside className="st-block st-list">
        <h3>What crosses a boundary</h3>
        <p>Use a constant, a named reservation, installation price or a table of values for each alternative. An empty option in a table means the installed part.</p>
        <p>Combine values by sum, minimum or maximum. Check the limits at each path. Pass the result, the surplus above a minimum or the slack below a maximum up to the parent.</p>
        <p>The trade-off axis breaks ties on installation cost. Use empty text for the root path. Reservation totals follow the model’s concurrent or exclusive rules.</p>
        <h3>Verification</h3>
        <p>Use Edit JSON to set design and validation cases before comparing ranks. Only hold back cases you have not used to choose an allocation.</p>
      </aside>
    </div>
  </>;
}
