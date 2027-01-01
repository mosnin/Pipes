"use client";
import {useState} from "react";
import {Input} from "@/components/ui/input";
import {Select} from "@/components/ui/select";
import {Action,Notice} from "../ui";
import type {Cell} from "@/domain/cloud/reservations/local";
import {poolSchema,type Pool} from "@/domain/cloud/reservations/solve";

function Entry({label,note,value,change}:{label:string;note:string;value:number;change:(n:number)=>void}){
  return <label><small>{note}</small><Input aria-label={label} density="compact" inputMode="numeric"
    value={Number.isFinite(value)?String(value):""} onChange={e=>{
      const s=e.target.value;
      if(/^\d{0,11}$/.test(s))change(s.length?Number(s):NaN);
    }}/></label>;
}

export function EditPool({cells,names,input,apply,cancel}:{cells:Cell[];names:string[];input:Pool;
  apply:(pool:Pool)=>void;cancel:()=>void}){
  const [data,update]=useState<Pool>(input);
  const [message,note]=useState("");
  function set(i:number,patch:Partial<Pool["cells"][number]>) {
    update({...data,cells:data.cells.map((r,k)=>k===i?{...r,...patch}:r)});
    note("");
  }
  function check(){
    const result=poolSchema.safeParse(data);
    if(!result.success){
      const issue=result.error.issues[0],i=issue.path[1];
      note((typeof i==="number"?names[i]+" · ":"")+"Enter whole amounts, starts from 1 to 25 and at least one order per sequence.");
      return;
    }
    const bad=data.cells.findIndex(c=>c.last<c.first);
    if(bad>=0){note(names[bad]+" needs an ordered start window.");return;}
    apply(result.data);
  }
  return <section className="pl-form" aria-label="Pool settings">
    <div className="pl-tools">
      <Entry label="Pool limit" value={data.capacity} note="Limit per slot" change={capacity=>update({...data,capacity})}/>
      <label><small>Resource</small>
        <Select aria-label="Resource unit" value={data.unit} onValueChange={s=>update({...data,unit:s as Pool["unit"]})}
          options={poolSchema.shape.unit.options.map(value=>({value,label:value}))} size="sm"/>
      </label>
      <div className="pl-buttons"><Action onClick={cancel}>Cancel</Action><Action primary onClick={check}>Compare calendars</Action></div>
    </div>
    <p>Set the amount a stream needs for one turn. A start window can move the whole sequence.
      Keep sets the fewest local orders you will accept. Every outside request stays available.</p>
    {message&&<Notice>{message}</Notice>}
    {cells.map(({id,table},i)=>{
      const row=data.cells[i],name=names[i];
      return <fieldset key={id}>
        <legend>{name}</legend>
        <div className="pl-fields">
          {table.lanes.map(({source},k)=><Entry key={k} note={"ABCD"[k]+" · "+source} label={name+" amount "+(k+1)}
            value={row.amounts[k]} change={n=>set(i,{amounts:row.amounts.map((m,j)=>k===j?n:m)})}/>)}
          <Entry label={name+" first start"} note="Earliest" value={row.first} change={first=>set(i,{first})}/>
          <Entry label={name+" last start"} note="Latest" value={row.last} change={last=>set(i,{last})}/>
          <Entry label={name+" minimum orders"} note="Keep" value={row.keep} change={keep=>set(i,{keep})}/>
        </div>
      </fieldset>;
    })}
    {data.cells.length>3&&<div className="pl-buttons"><Action onClick={cancel}>Cancel</Action>
      <Action primary onClick={check}>Compare calendars</Action></div>}
  </section>;
}
