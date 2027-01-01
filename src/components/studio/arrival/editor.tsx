"use client";

import { Action } from "@/components/cloud/ui";
import { prettyUnit,unitOf } from "@/domain/studio/evaluate";
import { ticks,type Study } from "@/domain/studio/arrival/clock";
import type { Result } from "@/domain/studio/transitions/run";
import { number,useStudio } from "../context";
import { Field,Menu,saveFile } from "../controls";
import { tickUnit,type Draft,type Span } from "./config";

function Range({name,value,change,min,max}:{
  name:string;value:Span;change:(s:Span)=>void;min:number;max:number;
}){
  return <div className="arrival-range">
    <strong>{name}</strong>
    {value.map((v,i)=><Field key={i} label={(i?"Latest ":"Earliest ")+name} type="number"
      step={1} value={v} min={min} max={max} onChange={e=>change(i?[value[0],e.target.value]:[e.target.value,value[1]])}/>)}
  </div>;
}

export function Editor({r,data,write,s,error,check,reset,widen}:{
  r:Result;data:Draft;write:(v:Draft)=>void;s?:Study;error?:string;
  check:()=>void;reset:()=>void;widen?:(future:boolean)=>void;
}){
  const {a}=useStudio();
  const {time}=a.book;
  const max=ticks(a);
  const edit=(patch:Partial<Draft>)=>write({...data,...patch});
  const options=[...a.variables].filter(([,v])=>v.part.kind!=="cloud").map(([p,v])=>({value:p,label:v.part.name+" · "+p}));
  const handoff=data.target?prettyUnit(unitOf(a,data.target)):"";
  return <div className="cc-layout">
    <div>
      <div className="cc-bordered cc-caption">
        <h3>Dispatch times</h3>
        <p>One tick is {number(time.dt)} {tickUnit(time.unit)}. Start ticks run from 0 to {max-1}. Both ends of each window are included.</p>
      </div>
      <div className="arrival-range arrival-label"><span>Release</span><span>Earliest tick</span><span>Latest tick</span></div>
      {data.launch.map((v,i)=><Range key={i} name={"round "+(i+1)} value={v} min={0} max={max-1}
        change={next=>edit({launch:data.launch.map((old,k)=>k===i?next:old)})}/>)}
      <div className="cc-controls">
        <Field label="Review between rounds (ticks)" value={data.pause} type="number" min={0} max={max} step={1}
          onChange={e=>edit({pause:e.target.value})}/>
        <Field label="Finish by tick" value={data.deadline} type="number" min={1} max={max} step={1}
          onChange={e=>edit({deadline:e.target.value})}/>
      </div>
      <div className="cc-bordered cc-caption">
        <h3>Job durations</h3>
        <p>Each job begins with its round. Its proposed setting takes effect at completion. Durations can vary independently.</p>
      </div>
      <div className="arrival-range arrival-label"><span>Setting</span><span>Shortest</span><span>Longest</span></div>
      {r.quote.changes.map(({path})=><Range key={path} name={path} min={1} max={max}
        value={data.duration[path]??["1","1"]} change={v=>edit({duration:{...data.duration,[path]:v}})}/>)}
      <div className="cc-bordered cc-caption">
        <h3>Handoff at {number(time.stop)} {tickUnit(time.unit)}</h3>
        <p>Choose a final reading in addition to the system checks and the required result. Equal limits mean an exact target.</p>
      </div>
      <div className="cc-controls">
        <Menu label="Final measurement" value={data.target} choose={target=>edit({target,min:"",max:""})}
          options={[{value:"",label:"No extra requirement"},...options]}/>
        {data.target&&<>
          <span>{handoff||"Unitless"}</span>
          <Field label="Minimum at handoff" type="number" value={data.min} onChange={e=>edit({min:e.target.value})}/>
          <Field label="Maximum at handoff" type="number" value={data.max} onChange={e=>edit({max:e.target.value})}/>
        </>}
      </div>
    </div>
    <aside className="cc-notes handoff-panel">
      <h3>Calculation</h3>
      {s&&<dl>
        <dt>Fixed calendars</dt><dd>{number(s.budget.plans)}</dd>
        <dt>Duration combinations</dt><dd>{number(s.budget.worlds)}</dd>
        <dt>Cases</dt><dd>{number(s.budget.cells)}</dd>
        <dt>At most</dt><dd>{number(s.budget.calls)} runs</dd>
        <dt>Budget used</dt><dd>{number(100*s.budget.work/s.budget.limit)}%</dd>
      </dl>}
      {(error||s&&!s.budget.runnable)&&<p role="alert">{error??"Reduce the windows or shorten the clock before running."}</p>}
      <div className="cc-flex">
        <Action primary disabled={!s?.budget.runnable} onClick={check}>Check windows</Action>
        <Action disabled={!s} onClick={()=>s&&saveFile("dispatch-windows.json",JSON.stringify(s.clock,null,2))}>Save windows</Action>
        <Action onClick={reset}>Reset windows</Action>
      </div>
      {widen&&<div className="cc-flex">
        <Action onClick={()=>widen(true)}>Vary both jobs</Action>
        <Action onClick={()=>widen(false)}>Remove final target</Action>
      </div>}
      <p>Each case carries stocks, delayed transfers and controller state through the entire simulation. The two runs use the same seed and different integration steps.</p>
      <p>Check the underlying round plan separately. Timing keeps the same jobs, teams and order. No jobs are dispatched.</p>
    </aside>
  </div>;
}
