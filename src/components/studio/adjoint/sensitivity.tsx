"use client";

import {useEffect,useRef,useState} from "react";
import {Action} from "@/components/cloud/ui";
import type {Request} from "@/domain/studio/adjoint/selection";
import {READINGS} from "@/domain/studio/format";
import {calculation} from "../calculation";
import {CheckTabs} from "../checks";
import {readings,useStudio} from "../context";
import {Field,Head,Menu,Segments,toggleList,useChoices} from "../controls";
import {Ranking} from "./charts";
import {ReplayChart} from "./cases";
import {Detail} from "./detail";
import {qty} from "./numbers";
import type {Answer,Input} from "./worker";
import "./panel.css";

type Custom=Extract<Request["target"],object>;
function Quantity({target,run}:{target:Custom;run:(goal:Custom)=>void}){
  const {a}=useStudio();
  const [goal,set]=useState(target);
  const {vars}=useChoices();
  const {start,stop,unit}=a.book.time;
  const at=(name:"from"|"until",label:string,value:number)=>
    <Field label={label+" ("+unit+")"} type="number" min={start} max={stop}
      placeholder={String(value)} value={goal[name]??""}
      onChange={e=>set({...goal,[name]:e.target.value===""?undefined:Number(e.target.value)})}/>;
  return <form className="sv-custom st-block" onSubmit={e=>{e.preventDefault();run(goal);}}>
    <Menu label="Quantity" options={vars} value={goal.path} choose={path=>set({...goal,path})}/>
    <Menu label="Statistic" options={READINGS.map(value=>({value,label:readings[value]}))}
      value={goal.reading??"end"} choose={v=>set({...goal,reading:v as Custom["reading"]})}/>
    {at("from","From",start)}{at("until","Until",stop)}
    <Action type="submit" primary>Measure</Action>
  </form>;
}

export function Sensitivity(){
  const {a,sensitivityTarget,exercise,update,change,focusSensitivity}=useStudio();
  const {book,goals}=a;
  const installed=Array.from(a.variables.values());
  const first=installed.find(v=>v.part.kind==="stock")??installed.find(v=>v.part.kind!=="cloud");
  const [request,ask]=useState<Request>(()=>{
    if(sensitivityTarget!==undefined&&goals[sensitivityTarget])return {target:sensitivityTarget};
    if(!goals.length&&first)return {target:{path:first.path,reading:"end"}};
    return {};
  });
  const [delivery,accept]=useState<{request:Request;book:Input["book"];answer:Answer}>();
  const [caseIndex,selectCase]=useState(0);
  const [edited,modified]=useState(false);
  const [side,selectSide]=useState<"Settings"|"Replays">("Replays");
  const [pane,show]=useState<"Settings"|"Details">("Settings");
  const tool=useRef<HTMLDivElement>(null);
  const jump=useRef<"detail"|"review"|"top"|undefined>(undefined);
  const answer=delivery?.book===book&&delivery?.request===request?delivery.answer:undefined;
  const ready=answer&&"report" in answer?answer:undefined;
  const prior=!answer&&delivery?.book===book&&delivery.request.target===request.target&&
    delivery.request.together===request.together&&"report" in delivery.answer?delivery.answer.report:undefined;
  const r=ready?.report??prior;
  const target=request.target;
  const custom=typeof target==="object"?target:undefined;
  const unavailable=!first||!a.controls.size;
  useEffect(()=>{
    if(unavailable)return;
    const job=calculation<Answer>(()=>new Worker(new URL("./worker.ts",import.meta.url),{type:"module"}));
    function finish(answer:Answer){
      job.terminate();
      accept({request,answer,book});
    }
    job.onmessage=e=>finish(e.data);
    job.onerror=error=>finish({error});
    job.start({book,request} satisfies Input);
    return ()=>job.terminate();
  },[book,request,unavailable]);
  useEffect(()=>{
    if(!answer||!jump.current)return;
    const node=tool.current;
    const next=jump.current;
    jump.current=undefined;
    if(!node)return;
    if(next==="top"||"error" in answer)node.scrollTop=0;
    else{
      const section=node.querySelector<HTMLElement>(next==="detail"?".sv-detail":".sv-trial");
      if(section){
        const area=node.getBoundingClientRect(),box=section.getBoundingClientRect();
        if(next==="review")node.scrollTop+=box.top-area.top-8-(node.querySelector<HTMLElement>(".sv-tabs")?.offsetHeight??0);
        else if(box.top>area.bottom-190||box.top<area.top)node.scrollTop=0;
      }
    }
  },[answer]);
  function reset(target?:Request["target"]){
    focusSensitivity(typeof target==="number"?target:undefined);
    show("Settings");jump.current="top";
    ask({together:request.together,target});
  }
  const compare=!!r?.trial?.cases.length&&!edited;
  const showPlot=compare&&side==="Replays";
  const chooseCase=(i:number)=>{
    selectCase(i);
    show("Details");
    requestAnimationFrame(()=>{
      const section=tool.current?.querySelector(".sv-findings");
      if(!section||!tool.current)return;
      const area=tool.current.getBoundingClientRect(),box=section.getBoundingClientRect();
      const top=area.top+(tool.current.querySelector<HTMLElement>(".sv-tabs")?.offsetHeight??0);
      if(box.bottom>area.bottom||box.top<top)tool.current.scrollTop+=box.top-top-8;
    });
  };
  const draft=ready?.book;
  const scope=request.together?"Definition":"Instance";
  return <div className="st-scroll sv" ref={tool} aria-busy={!unavailable&&!answer}>
    <CheckTabs/>
    <Head title="Sensitivity" detail={exercise?"Base system only. Test a change to replay every saved scenario.":<span className="sv-intro">Trace the settings that influence a measurement.</span>}>
      {toggleList(["Instance","Definition"] as const,scope,v=>{
        ask({target,setting:r?.selected.path,together:v==="Definition"});
      },"Change scope")}
    </Head>
    {unavailable?<div className="st-block st-list"><p>Add an adjustable constant and a numerical quantity to trace a measurement.</p>
      <Action onClick={()=>change("Build")}>Edit system</Action></div>:<>
      <div className="sv-target st-block">
        <Menu label="Measurement" value={custom?"custom":target===undefined?"auto":String(target)}
          options={[...(goals.length?[{value:"auto",label:"Automatic · Prioritize missed targets"}]:[]),
            ...goals.map((g,i)=>({value:String(i),label:g.name+" · "+g.variable})),
            {value:"custom",label:"Custom measurement"}]}
          choose={v=>reset(v==="auto"?undefined:v==="custom"?{path:r?.goal.variable??first.path,reading:"end"}:Number(v))}/>
        {r&&<div className="sv-readout"><div><small>{readings[r.goal.reading]}
          {r.original.at!==undefined?" at "+qty(r.original.at,r.clock):""}</small><strong>{r.goal.name}</strong></div>
          <b>{qty(r.reading,r.unit)}</b></div>}
      </div>
      {custom&&<Quantity target={custom} run={reset}/>}
      {!answer&&<div role="status" className="st-block sv-progress">Replaying the model…</div>}
      {answer&&"error" in answer&&<div className="st-block st-list"><p role="alert">{answer.error}</p>
        <div className="st-actions"><Action onClick={()=>ask({...request})}>Retry</Action>
          {!!request.setting&&<Action onClick={()=>reset(target)}>Reset setting</Action>}</div>
      </div>}
      {r&&<>
        <div className="sv-tabs"><Segments values={compare?["Settings","Replays","Details"] as const:["Settings","Details"] as const}
          value={pane==="Details"?"Details":showPlot?"Replays":"Settings"} onChange={v=>{
            if(v!=="Details")selectSide(v);
            show(v==="Details"?"Details":"Settings");
            const el=tool.current,body=el?.querySelector(".sv-body");
            if(el&&body)el.scrollTop+=body.getBoundingClientRect().top-el.getBoundingClientRect().top-(el.querySelector<HTMLElement>(".sv-tabs")?.offsetHeight??0);
          }} label="Sensitivity view"/></div>
        <div className="sv-body" data-pane={pane} inert={!!prior}>
          <div className="sv-side">
            {compare&&<div className="sv-switch">{toggleList(["Replays","Settings"] as const,side,selectSide,"Rank or compare")}</div>}
            {showPlot&&<ReplayChart r={r} index={caseIndex} chooseCase={chooseCase}/>}
            <div hidden={showPlot}><Ranking r={r} choose={setting=>{
              show("Details");
              if(r.selected.path!==setting){
                jump.current="detail";
                ask({target,together:request.together,setting});
              }
            }}/></div>
          </div>
          <Detail r={r} index={caseIndex} modified={modified} chooseCase={chooseCase} key={r.expected} trace={goal=>{
            focusSensitivity(goal);
            jump.current="top";
            ask({target:goal,setting:r.selected.path,together:request.together});
          }} run={change=>{
            jump.current="review";
            modified(false);selectCase(0);selectSide("Replays");
            ask({...request,setting:r.selected.path,change});
          }} apply={draft?()=>update(()=>draft,"Updated "+r.selected.name+" after replay","Checks"):undefined}/>
        </div>
      </>}
    </>}
  </div>;
}
