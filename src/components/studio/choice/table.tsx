"use client";

import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {Field,Menu} from "../controls";
import {bytes,signal,type Plan} from "@/domain/studio/choice/grid";
import {NumberField,pages,update} from "./fields";

type Matrix=Extract<Plan,{kind:"grid"}>;
type Props={plan:Matrix;edit:(p:Matrix)=>void};

export function TableSetup({plan,edit}:Props){
  const {problem:p}=plan;
  const [at,move]=useState(0),[index,pick]=useState(0);
  const row=Math.min(at,p.rows.length-1),item=p.rows[row];
  const k=Math.min(index,p.alternatives.length-1),option=p.alternatives[k],entry=item.values[option];
  function write(i:number,n:number){
    const next={...item,values:{...item.values,[option]:update(entry,i,i&&Number.isNaN(n)?null:n)}};
    edit({...plan,problem:{...p,rows:update(p.rows,row,next)}});
  }
  function rename(name:string){
    const rows=p.rows.map(row=>{
      const values={...row.values,[name]:row.values[option]};
      delete values[option];return {...row,values};
    });
    edit({...plan,problem:{...p,alternatives:update(p.alternatives,k,name),rows}});
  }
  const enough=p.rows.length*p.alternatives.length<20_000&&JSON.stringify(plan).length<.83*bytes;
  return <>
    <div className="fp-box">
      <h3>Condition {row+1} of {p.rows.length}</h3>
      <Menu label="Condition values" value={String(row)} choose={s=>move(+s)}
        options={pages(p.rows.map((_,i)=>(i+1)+" · "+p.axes.map((_,j)=>signal(p,i,j)).join(" / ")))}/>
      <Menu label="Edit choice" value={String(k)} options={pages(p.alternatives)} choose={s=>pick(+s)}/>
      <div className="fp-pair">
        <NumberField label="Cost" value={entry[0]} update={n=>write(0,n)}/>
        {p.limits.map((name,i)=><NumberField key={name} label={name} value={entry[i+1]} unknown update={n=>write(i+1,n)}/>)}
      </div>
      <small>Each limit is the amount over its threshold. Zero or less passes. Clear a limit to mark it unknown.</small>
      <div className="fp-actions">
        <Action disabled={row===0} onClick={()=>move(row-1)}>Previous</Action>
        <Action disabled={row===p.rows.length-1} onClick={()=>move(row+1)}>Next</Action>
      </div>
    </div>
    <div className="fp-box">
      <h3>All conditions</h3>
      <form className="fp-row" key={option} onSubmit={event=>{
        event.preventDefault();
        const name=String(new FormData(event.currentTarget).get("option")??"");
        if(!/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(name)||Object.hasOwn(Object.prototype,name)||p.alternatives.includes(name)){
          const field=event.currentTarget.querySelector("input");
          field?.setCustomValidity("Use a new identifier starting with a letter.");field?.reportValidity();return;
        }
        rename(name);
      }}>
        <Field label="Choice name" name="option" maxLength={64} defaultValue={option} onChange={e=>e.currentTarget.setCustomValidity("")}/>
        <Action type="submit">Rename</Action>
      </form>
      <div className="fp-actions">
        {enough&&p.alternatives.length<24&&<Action onClick={()=>{
          let i=p.alternatives.length+1;
          while(p.alternatives.includes("option"+i))i++;
          const name="option"+i;
          pick(p.alternatives.length);
          edit({...plan,problem:{...p,alternatives:[...p.alternatives,name],
            rows:p.rows.map(r=>({...r,values:{...r.values,[name]:[0,...p.limits.map(()=>null)]}}))}});
        }}>Add choice</Action>}
        {p.alternatives.length>2&&<Action onClick={()=>{
          pick(Math.max(0,k-1));
          edit({...plan,problem:{...p,alternatives:p.alternatives.filter(x=>x!==option),
            rows:p.rows.map(r=>{const values={...r.values};delete values[option];return {...r,values};})}});
        }}>Remove choice</Action>}
        {enough&&p.limits.length<12&&<Action onClick={()=>{
          let i=p.limits.length+1;while(p.limits.includes("limit"+i))i++;
          edit({...plan,problem:{...p,limits:[...p.limits,"limit"+i],
            rows:p.rows.map(r=>({...r,values:Object.fromEntries(p.alternatives.map(x=>[x,[...r.values[x],null]]))}))}});
        }}>Add limit</Action>}
      </div>
      <small>Edit condition names, levels, units and the full grid in JSON. Use one row for each combination.</small>
    </div>
  </>;
}
