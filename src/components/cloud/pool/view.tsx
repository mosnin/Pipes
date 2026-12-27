"use client";

import {useMemo,useState} from "react";
import type {Plan} from "@/domain/cloud/plan";
import type {Project} from "@/domain/cloud/runtime";
import {instanceOf,type Hierarchy} from "@/domain/cloud/hierarchy";
import {blankPool,poolCells,solvePool,type Pool} from "@/domain/cloud/reservations/solve";
import type {Reservation} from "@/domain/cloud/reservations/draft";
import {readPool} from "@/domain/cloud/reservations/measure";
import {useCloud,useRecord} from "../data";
import {Action,CloudLink,Notice,short} from "../ui";
import {CalendarChart,download,fmt} from "./chart";
import {EditPool} from "./edit";
import {Choices} from "./compare";
import "./pool.css";

type Props={plan:Plan;hierarchy?:Hierarchy;version?:string;project?:Project;
  pool?:Reservation;editPool?:boolean;examplePool?:boolean;open:(id:string)=>void};

function defaults(plan:Plan,example:boolean,flex=false) {
  const start=blankPool(poolCells(plan));
  if(!example||start.cells.length!==4||start.cells.some(c=>c.amounts.length!==2))return start;
  return {...start,capacity:14,cells:start.cells.map((c,i)=>({...c,amounts:[4,2],
    first:i<2?1:2,last:i<2?1:flex?3:2}))};
}

export function SharedPool(props:Props){
  const {params}=useCloud();
  const review=!props.pool&&props.version?params.get("calendar"):"";
  const prior=useRecord("version",review??"");
  if(review){
    if(prior.error)return <Notice>Unable to reopen this reservation in the current workspace.</Notice>;
    if(!prior.data)return <p className="pl-help">Opening the saved inputs…</p>;
    if(!prior.data.pool||prior.data.pool.version!==props.version)
      return <Notice>The saved calendar belongs to a different source version.</Notice>;
  }
  return <Workspace {...props} key={review??""} prior={prior.data?.pool}/>;
}

function Workspace({plan,hierarchy,version,project,pool,editPool,examplePool,open,prior}:Props&{prior?:Reservation}){
  const sample=!!examplePool;
  const [input,update]=useState(()=>pool?.input??prior?.input??defaults(plan,sample));
  const [editing,edit]=useState(!pool&&!sample&&!prior);
  const [run,reset]=useState(0);
  const cells=useMemo(()=>poolCells(plan),[plan]);
  const names=cells.map(({id})=>instanceOf(hierarchy,id)?.names.join(" / ")||id);
  const result=useMemo(()=>{
    try {
      if(pool)return {live:project?readPool(plan,project,pool):undefined};
      if(!editing)return {study:solvePool(cells,input)};
    }catch(e){return {error:e instanceof Error?e.message:"Check the resource amounts."};}
    return {};
  },[pool,project,plan,editing,cells,input]);
  const accept=(p:Pool)=>{update(p);edit(false);reset(v=>v+1);};
  const live=result.live;
  const flex=sample&&input.cells[2]?.last===3;
  return <section className="pl-work" aria-label="Shared capacity">
    <div className="pl-tools">
      <div><strong>{pool?"Reserved calendar":"Shared pool"}</strong>
        <small>{cells.length} sequences · {fmt(input.capacity)} {input.unit} per slot</small></div>
      {pool?<div className="pl-buttons">
        <CloudLink href={"/systems?version="+pool.version+"&view=pool&calendar="+(version??project!.version)}>Reopen inputs</CloudLink>
        <Action onClick={()=>download("reservation-"+short(version??project!.version),pool)}>Export calendar</Action>
      </div>:!editing&&<div className="pl-buttons">
        {sample&&<Action onClick={()=>{const preset=defaults(plan,true,!flex);accept({...input,cells:input.cells.map((r,i)=>({...r,first:preset.cells[i].first,last:preset.cells[i].last}))});}}>{flex?"Fixed starts":"Flexible starts"}</Action>}
        <Action onClick={()=>edit(true)}>Edit demand</Action>
      </div>}
    </div>
    {prior&&!run&&<p className="pl-help">Using the saved inputs and tradeoff. The source is unchanged.</p>}
    {result.error?<Notice>{result.error}</Notice>:null}
    {pool&&!result.error?<><div className="pl-facts">
      <div><small>{live?"Turns recorded":"Peak demand"}</small><strong>{live?live.reported+" / "+live.turns:fmt(pool.calendar.peak)}</strong></div>
      <div><small>{live?"Joint orders left":"Joint orders"}</small><strong>{fmt(live?.remaining??pool.calendar.orders)}</strong></div>
      <div><small>{live?"Reported peak":"Last slot"}</small><strong>{live?fmt(live.recordedPeak):pool.calendar.end}</strong></div>
      <div><small>{live?"Possible peak":"Orders before"}</small><strong>{fmt(live?live.possiblePeak:pool.before.orders)}</strong></div>
    </div>
    <CalendarChart {...{cells,names,live,input,open}} book={pool.calendar}/>
    </>:editing?<EditPool {...{input,names,cells}} apply={accept} cancel={()=>edit(false)}/>:
      result.study&&version?<Choices key={run} prior={!run?prior?.point:undefined} result={result.study} edit={!!editPool} {...{version,cells,names,open}}/>:null}
    <p className="pl-help">{sample&&!pool?"The example starts with 4 units for A and 2 for B. ":""}
      Each turn occupies one planning slot. Counts assume independent choices. Slots do not schedule workers or measure equipment.</p>
  </section>;
}
