"use client";
import {useMemo,useRef,useState} from "react";
import useSWR from "swr";
import {CloudLink,useCloud} from "@/components/cloud/data";
import {Action,canEdit} from "@/components/cloud/ui";
import {useShell} from "@/components/shell/preferences";
import {fetcher} from "@/lib/swr";
import {economy,price,type Plan,type Request} from "@/domain/studio/sweep/plan";
import type {Header} from "@/domain/studio/sweep/types";
import {regionsSweep} from "@/domain/studio/examples/regions";
import {craneSweep} from "@/domain/studio/examples/crane-sweep";
import type {Assembly} from "@/domain/studio/assemble";
import {message,useStudio} from "../context";
import {CheckTabs} from "../checks";
import {DesignSetup} from "../architecture";
import {Field,Head,Menu} from "../controls";
import {createSearch} from "./local";
import {Sample} from "./sample";
import {Active,endpoint,send} from "./remote";
import {Board} from "./board";
import "./sweep.css";

function seed(a:Assembly,exercise:string):Request {
  if(a.book.root==="network"&&a.book.family?.slots.length===32&&a.controls.has("shift")&&a.controls.has("load"))return regionsSweep;
  if(a.book.root==="crane"&&a.goals[0]?.variable==="error"&&a.controls.has("gain")&&a.controls.has("payload")&&a.controls.has("length"))
    return craneSweep;
  const district=a.book.root==="district"&&a.controls.has("peak")&&a.goals[3]?.variable==="minimum";
  return {designs:256,partSize:12,finalists:12,study:district?{
    synthesis:{priority:"cost",budget:15,seed:33731},objective:{reading:3,direction:"max"},
    design:[{peak:61}],validation:[{peak:63}]
  }:{synthesis:{priority:"cost",seed:33731},exercise:exercise||undefined}};
}
function Offering({plan,use}:{plan:Plan;use:(n:number)=>void}){
  const {a}=useStudio();
  const deal=useMemo(()=>economy(a,plan),[a,plan]);
  if(!deal.saved)return <small>This size already minimizes baseline repeats.</small>;
  return <div className="st-list sw-option">
    <small>{deal.groups} groups of up to {deal.partSize} would save {deal.saved} runs. The designs stay the same.</small>
    <Action onClick={()=>use(deal.partSize)}>Reduce repeats</Action>
  </div>;
}
function Recent({release,open}:{release:string;open:(id:string)=>void}){
  const {guest}=useCloud();
  const {session}=useStudio();
  const {workspaceId}=useShell();
  const path=endpoint+"?release="+encodeURIComponent(release);
  const {data,error}=useSWR(guest?null:[path,workspaceId],()=>fetcher<Header[]>(path),{shouldRetryOnError:false});
  const list=guest?[...(session?.sweeps.values()??[])].reverse().filter(s=>s.plan.quote.release===release).map(s=>({
    quote:s.plan.quote,state:s.read().record?"finished":s.read().result?"frozen":"paused"
  })):data;
  if(error)return <div className="st-block" role="alert">{message(error)}</div>;
  if(!list?.length)return null;
  return <div className="st-block st-list">
    <h3>Recent searches</h3>
    {list.map(({quote:q,state})=><div className="st-result" key={q.id}>
      <div><span>{q.designs} designs · {state}</span><small>{q.parts} groups · {q.id.slice(0,11)}</small></div>
      <Action onClick={()=>open(q.id)}>Open</Action>
    </div>)}
  </div>;
}
export function Sweep(){
  const {a,session,change,saved,dirty,save,exercise}=useStudio();
  const {guest,params}=useCloud();
  const {workspaceId,role}=useShell();
  const [active,open]=useState(params.get("sweep")||undefined);
  const [request,update]=useState(()=>seed(a,exercise));
  const [editing,configure]=useState(false);
  const [parallel,workers]=useState(2);
  const [waiting,wait]=useState(false);
  const [issue,warn]=useState("");
  const scroll=useRef<HTMLDivElement>(null);
  const family=a.book.family;
  const ready=!!family?.slots.length;
  const job=active?session?.sweeps.get(active):undefined;
  const fingerprint=JSON.stringify(request);
  const {data:quote,error}=useSWR(ready&&!active&&!editing?["sweep-plan",a.book,request,workspaceId]:null,
    async()=>({plan:await price(a,request,workspaceId),fingerprint}),{shouldRetryOnError:false,revalidateOnFocus:false,keepPreviousData:true});
  const plan=quote?.plan;
  const pending=quote?.fingerprint!==fingerprint||!!error;
  function top(){if(scroll.current)scroll.current.scrollTop=0;}
  function show(next?:string){warn("");open(next);configure(false);top();}
  const pinned=!!saved&&saved===plan?.quote.release&&!dirty;
  const editable=guest||canEdit(role);
  async function start(single?:number){
    if(!plan||waiting||!editable||pending)return;
    wait(true);warn("");
    try{
      const q=plan.quote;
      if(guest){
        if(!session)throw Error("Open a sample workspace first.");
        const fresh=await createSearch(session,a.book,plan);
        show(q.id);
        fresh.run(parallel,single);
      }else{
        if(!pinned)throw Error("Save this version first.");
        const status=await send<Header>({release:q.release,command:{op:"start",request,expected:q.id}});
        show(status.quote.id);
      }
    }catch(err){warn(message(err));}finally{wait(false);}
  }
  const settings=<div className="st-block st-list sw-setup">
    <div className="st-strip"><h3>Search limits</h3><Action onClick={()=>{warn("");configure(true);top();}} disabled={waiting}>Conditions</Action></div>
    <div className="arch-fields">
      {([["designs","Design limit",2,4097],["partSize","Group size",1,48],["finalists","Shortlist",2,60]] as const).map(([key,label,min,max])=>
        <Field key={key} type="number" label={label} step={1} min={min} max={max} required disabled={waiting}
          value={request[key]||""} onChange={e=>{warn("");update({...request,[key]:Number(e.target.value)});}}/>)}
      {guest&&<Menu label="Workers" value={String(parallel)} choose={v=>workers(Number(v))} options={["1","2","3","4"]} disabled={waiting}/>}
    </div>
    {plan&&!pending&&<Offering plan={plan} use={partSize=>update({...request,partSize})}/>}
    {guest?<small>This tab keeps the last 12 searches. Download experiment evidence before closing it.</small>:!pinned&&<small>Save this version to share a search with agents.</small>}
    {request!==craneSweep&&<Action onClick={()=>{update(seed(a,exercise));warn("");}}>Reset limits and conditions</Action>}
  </div>;
  const begin=<>{guest||pinned?<Action primary disabled={!plan||waiting||!editable||pending} onClick={()=>void start()}>
    {waiting?"Starting…":guest&&plan&&session?.sweeps.has(plan.quote.id)?"Open search":guest?"Start search":"Start workspace search"}
  </Action>:<Action primary disabled={!editable||waiting} onClick={()=>save("")}>Save for search</Action>}</>;
  const title="Design sweep";
  const description=guest?"Compare implementation choices and host settings in parallel.":"Share a fixed search across people and agents.";
  return <div className="st-scroll sw arch" ref={scroll}>
    <CheckTabs/>
    {!ready?<><Head title={title} detail="Choose replaceable subsystems and specify their alternatives.">
      <Action primary onClick={()=>change("Architecture")}>Set up alternatives</Action>
    </Head><div className="st-block st-list">
      <p>Each design can combine different components and host settings under the same requirements.</p>
      <CloudLink href="/studio?example=crane&view=sweep">Open the crane example</CloudLink>
    </div></>:active?guest?job?<Sample job={job} parallel={parallel} back={()=>show()}/>:
      <div className="st-block st-list"><p>The search is unavailable in this sample tab.</p><Action onClick={()=>show()}>Search setup</Action></div>:
      <Active id={active} back={()=>show()}/>:editing?<><Head title="Sweep conditions" detail="Set what may change, the objective and the conditions to reserve.">
        <Action onClick={()=>{configure(false);top();}}>Cancel</Action>
        <Action primary type="submit" form="architecture-query">Use conditions</Action>
      </Head>
      <DesignSetup family={family!} disabled={waiting} group={request.study} start={async study=>{
        update({...request,study});configure(false);top();
      }}/></>:plan?<Board plan={plan} title={title} description={description} settings={settings}
        issue={error?message(error):issue} toolbar={begin} run={guest&&!waiting&&!pending?v=>void start(v):undefined}
        footer={guest||pinned?<Recent release={plan.quote.release} open={show}/>:undefined}/>:
      <><Head title={title} detail={description}/>
        <div className="st-two arch-grid">
          <div className="st-block">{error?<p role="alert">{message(error)}</p>:<p role="status">Checking simulation limits…</p>}</div>
          {settings}
        </div>
      </>}
  </div>;
}
