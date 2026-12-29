"use client";

import {useState,type FormEvent} from "react";
import {Input} from "@/components/ui/input";
import {SurfaceButton} from "@/components/ui/button";
import {type MixRow,admissions} from "@/domain/evals/mix-examples";
import {caseMix,type Counts} from "../../../../integrations/fabric1/work-mix.mjs";
import {Action,Notice} from "../ui";

const windows=["before","after"] as const;
const titles=["Starts","Delivered","Open"];
type Edits={rows:MixRow[];save:(rows:MixRow[])=>void;cancel:()=>void};
export function StartsEditor({rows,save,cancel}:Edits){
  const [ids,set]=useState(rows.map((_,i)=>i));
  const [issue,warn]=useState("");
  const blank=(i:number):MixRow=>({label:"Group "+(i+1),before:[0,0,0],after:[0,0,0],weight:1});
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const form=new FormData(e.currentTarget);
    const draft=ids.map(i=>{
      const read=(k:string)=>[0,1,2].map(j=>Number(form.get(i+"-"+k+"-"+j))) as Counts;
      const label=String(form.get(i+"-name")??"").trim();
      return {label,weight:Number(form.get(i+"-weight")),before:read("before"),after:read("after")};
    });
    try{
      if(draft.some(g=>!g.label)||new Set(draft.map(g=>g.label.toLowerCase())).size!==draft.length)
        throw Error("Give each group a distinct name.");
      caseMix(admissions(draft),{reference:"custom",weights:draft.map(g=>g.weight)});
      save(draft);
    }catch(err){warn(err instanceof Error?err.message:"Review the group counts.");}
  }
  return <form className="wm-editor" onSubmit={submit}>
    <div className="wm-line">
      <h2>Admission windows</h2>
      <Action type="button" disabled={ids.length>=100} onClick={()=>set([...ids,Math.max(...ids,rows.length-1)+1])}>Add group</Action>
    </div>
    <p>Count every start once under the same eligibility rule and cutoff. Delivered means finished without correction. Include failed, canceled and corrected work in starts. Open work may still go either way.</p>
    {ids.map((i,index)=>{
      const g=rows[i]??blank(i);
      return <fieldset key={i}>
        <legend>Group {index+1}</legend>
        <div className="wm-names">
          <label>Local label<Input density="compact" aria-label={"Group "+(index+1)+" label"} required
            maxLength={60} name={i+"-name"} defaultValue={g.label}/></label>
          <label>Weight<Input density="compact" type="number" aria-label={"Group "+(index+1)+" weight"}
            min={0} max={10000000} required step={1} name={i+"-weight"} defaultValue={g.weight}/></label>
          <SurfaceButton type="button" className="wm-quiet" disabled={ids.length===1}
            aria-label={"Remove group "+(index+1)} onClick={()=>set(ids.filter(id=>id!==i))}>Remove</SurfaceButton>
        </div>
        {windows.map(k=><div key={k} className="wm-counts">
          <strong>{k==="before"?"Before":"After"}</strong>
          {titles.map((name,j)=><label key={name}>{name}
            <Input density="compact" type="number" inputMode="numeric" min={0} max={10000000} step={1} required
              name={i+"-"+k+"-"+j} defaultValue={g[k][j]} aria-label={"Group "+(index+1)+" "+k+" "+name.toLowerCase()}/>
          </label>)}
        </div>)}
      </fieldset>;
    })}
    <p>Weights only apply to the custom reference. Use relative counts such as 2, 1 and 1. A group with zero weight can still receive starts in a shift.</p>
    {issue&&<Notice>{issue}</Notice>}
    <div className="cloud-actions">
      <Action type="submit" primary>Apply counts</Action>
      <Action type="button" onClick={cancel}>Cancel</Action>
    </div>
  </form>;
}
