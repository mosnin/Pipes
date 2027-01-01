"use client";

import {useRef,useState} from "react";
import {mixExample,type Demo,type MixRow} from "@/domain/evals/mix-examples";
import {caseMix,readMixReview,type Options,type Admissions} from "../../../../integrations/fabric1/work-mix.mjs";
import {CloudTitle,Jump,Modes,Notice} from "../ui";
import {StartsEditor} from "./starts";
import {WorkReview} from "./review";

type State={set:Demo|"custom"|"review";rows:MixRow[];options:Options};
function example(set:Demo):State{
  return {set,rows:mixExample(set),options:{targetBP:set==="reversal"?0:500,shiftBP:set==="reversal"?2000:1000}};
}

export function WorkMix(){
  const [state,update]=useState(()=>example("fleet"));
  const [editing,edit]=useState(false);
  const [revision,reset]=useState(0);
  const [issue,warn]=useState("");
  const picker=useRef<HTMLInputElement>(null);
  const action=useRef(0);
  function choose(next:State){
    action.current++;
    update(next);edit(false);reset(i=>i+1);warn("");
  }
  async function load(file:File){
    const current=++action.current;
    try{
      if(file.size>196608)throw Error("Use a counts file or review up to 192 KiB.");
      const data=JSON.parse(await file.text());
      if(current!==action.current)return;
      const review=data?.format==="fabric1.work-mix-review.v1"?readMixReview(data):null;
      const counts:Admissions=review?review.counts:data;
      if(!review)caseMix(counts);
      const options=review?.settings??{reference:"before",targetBP:500,shiftBP:1000};
      const rows=counts.groups.map((row,i)=>({...row,label:"Group "+(i+1),weight:options.weights?.[i]??row.before[0]}));
      choose({set:review?"review":"custom",rows,options});
    }catch(e){
      if(current===action.current)warn(e instanceof Error&&!(e instanceof SyntaxError)?e.message:"Choose a JSON counts file or review.");
    }
  }
  const source=state.set==="custom"?"Local counts":state.set==="review"?"Recomputed file":"Example data";
  return <>
    <CloudTitle title="Work mix" subline="Compare delivery when different kinds of work arrive.">
      <Jump href="/evaluations">Evaluations</Jump>
    </CloudTitle>
    <div className="cloud-bar">
      {!editing&&<Modes<string> value={state.set} label="Example comparison" onSelect={v=>choose(example(v as Demo))}
        choices={[["fleet","Agent fleet"],["reversal","Reversal"],["gaps","Missing group"]]}/>}
      <small>{source} · {state.rows.length} {state.rows.length===1?"group":"groups"}</small>
      <input hidden type="file" accept=".json,application/json" ref={picker} aria-label="Choose work mix file"
        onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void load(file);}}/>
    </div>
    {issue&&<div className="cloud-bar"><Notice>{issue}</Notice></div>}
    {editing?<StartsEditor rows={state.rows} cancel={()=>edit(false)}
      save={rows=>choose({set:"custom",rows,options:state.options})}/>:
      <WorkReview key={revision} rows={state.rows} initial={state.options}
        edit={options=>{action.current++;warn("");update({...state,options});edit(true);}}
        onLoad={()=>picker.current?.click()}/>}
  </>;
}
