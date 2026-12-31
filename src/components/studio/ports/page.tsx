"use client";

import { Select } from "@/components/ui/select";
import {useEffect,useMemo,useRef,useState} from "react";
import {Segmented} from "@/components/ui/segmented";
import {SurfaceButton} from "@/components/ui/button";
import {Action} from "../../cloud/ui";
import {useCloud} from "../../cloud/data";
import {message,useStudio} from "../context";
import {saveFile} from "../controls";
import type {Assembly} from "@/domain/studio/assemble";
import {within} from "@/domain/studio/format";
import {indexStructure,ancestry,type Direction,type Item} from "@/domain/studio/structure/tree";
import {checks,studyPorts,type Request,type PortStudy} from "@/domain/studio/ports/study";
import {exportRules,exportPorts,restorePorts,maxFile} from "@/domain/studio/ports/report";
import {Connections} from "./matrix";
import {PortInspector,type Props as Inspector,type Side} from "./inspector";
import {PortChart} from "./chart";
import "./ports.css";

type Props={selection:string;back:(item?:Item)=>void};
const layouts=[{label:"Matrix",value:"matrix" as const},{label:"Layers",value:"layers" as const},{label:"Rings",value:"rings" as const}];
const meanings=[{label:"Wiring",value:"wiring" as const},{label:"Influence",value:"influence" as const}];
type Layout=typeof layouts[number]["value"];
type Draft={a:Assembly;v:PortStudy;saved:Map<string,PortStudy["settings"]>};
type State={a:Assembly;error:string}|Draft;
function create(a:Assembly,path:string,selection:string,q:URLSearchParams):State{
  try{
    const x=indexStructure(a,q.get("direction")==="wiring"?"wiring":"influence");
    const nested=[...a.scopes.values()].filter(s=>within(s.path,path)&&s.ports.length);
    if(!nested.length)return {a,error:"No public ports here. Expose a quantity or choose a system with ports."};
    const selected=nested.find(s=>s.path===selection&&selection!==path)??
      nested.find(s=>s.path!==path&&s.ports.length>1)??nested[0];
    const focus=q.get("ports")??selected.path;
    const s=a.scopes.get(focus);
    const fromPort=q.get("fromPort")??s?.ports[0]?.id;
    const toPort=q.get("toPort")??s?.ports.find(p=>p.id!==fromPort&&p.kind==="info_out")?.id??s?.ports.at(-1)?.id;
    const expect=checks.find(k=>k===q.get("expect"));
    const rules=expect&&fromPort&&toPort?[{from:fromPort,to:toPort,expect}]:[];
    if(q.has("expect")&&!expect)return {a,error:"Unknown port requirement."};
    const review=studyPorts(x,path,{focus,fromPort,toPort,rules});
    return {a,v:review,saved:new Map()};
  }catch(err){return {a,error:message(err)};}
}
export default function Ports({selection,back}:Props){
  const {a,scope}=useStudio();
  const {params}=useCloud();
  const [state,set]=useState(()=>create(a,scope.path,selection,params));
  const current=useMemo(()=>state.a===a?state:create(a,scope.path,selection,new URLSearchParams()),[a,scope.path,selection,state]);
  const [layout,draw]=useState<Layout>(()=>layouts.find(e=>e.value===params.get("shape"))?.value??"matrix");
  const [tab,setTab]=useState<Inspector["tab"]>("path");
  const [side,watch]=useState<Side>();
  const [h,hover]=useState<number>();
  const [marked,pin]=useState<number>();
  const [note,tell]=useState("");
  const [error,warn]=useState("");
  const loader=useRef<HTMLInputElement>(null);
  const desk=useRef<HTMLDivElement>(null);
  const action=useRef(0);
  useEffect(()=>()=>{action.current++;},[a]);
  if("error" in current)return <div className="sx">
    <div className="sx-tools"><Action onClick={()=>back()}>← Structure</Action>
      <Action onClick={()=>set(create(a,scope.path,selection,new URLSearchParams()))}>Use defaults</Action></div>
    <p className="sx-empty" role="alert">{current.error}</p>
  </div>;
  const {v,saved}=current;
  const {index,part,root,summary:s}=v;
  const boundary=index.paths.get(scope.path)!;
  const choices=ancestry(index,boundary,part);
  const options=index.items.slice(boundary.id,boundary.end).filter(n=>n.kind==="system"&&a.scopes.get(n.path)!.ports.length);
  const active=side??(s.level===null&&s.insideSteps?"inside":"outside");
  const shape=v.trace?layout:"matrix";
  function reset(){
    action.current++;
    pin(undefined);hover(undefined);warn("");tell("");
  }
  function changeReview(next:PortStudy){
    const memo=new Map(saved);
    memo.set(part.definition,v.settings);
    reset();watch(undefined);
    set({a,v:next,saved:memo});
  }
  function apply(p:Partial<Request>,path=root.path,direction=index.direction){
    reset();
    try{
      const focus=p.focus??part.path;
      const dest=index.paths.get(focus)!;
      const old=dest.definition===part.definition?v.settings:saved.get(dest.definition);
      const context=within(focus,path)?path:boundary.path;
      const first=old===v.settings&&context===root.path?v.settings.first:0;
      const next=studyPorts(direction===index.direction?index:indexStructure(a,direction),
        context,{...old,first,...p,focus});
      changeReview(next);
      if(direction!==index.direction&&s.rules)tell("Rechecked the current rules using "+direction+".");
    }catch(err){warn(message(err));}
  }
  async function save(rules:boolean){
    reset();
    const token=action.current;
    try{
      const file=rules?exportRules(v):await exportPorts(v);
      if(action.current!==token)return;
      saveFile(rules?"fabric1-port-rules.json":"fabric1-port-review.json",JSON.stringify(file));
      tell(rules?"Rules saved for any matching interface.":"Review saved. Keep the original system with it.");
    }catch(err){if(token===action.current)warn(message(err));}
  }
  async function load(file:File){
    reset();
    const token=action.current;
    try{
      if(file.size>maxFile)throw Error("Choose a file up to 2 MiB.");
      const {view,reused}=await restorePorts(a,root.path,part.path,await file.text());
      if(token!==action.current)return;
      if(!within(view.root.path,scope.path))throw Error("Open the outer system before loading this review.");
      changeReview(view);draw("matrix");setTab(reused?"rules":"path");
      tell(reused?"Rules applied to this interface.":"Review recomputed and verified.");
    }catch(err){
      if(token===action.current)warn(err instanceof SyntaxError?"Choose valid JSON.":message(err));
    }
  }
  function jump(selector:string){
    const t=desk.current?.querySelector<HTMLElement>(selector);
    t?.scrollIntoView({block:"start"});t?.focus({preventScroll:true});
  }
  return <div className="sx ports" ref={desk} role="region" aria-label="Port checks">
    <div className="sx-tools">
      <Action onClick={()=>back(part)}>← Structure</Action>
      <Segmented<Layout> label="Port layout" size="sm" value={shape} options={layouts}
        onValueChange={choice=>{
          reset();draw(choice);
          if(choice!=="matrix"&&!v.trace)warn("Choose a wider scope to map this binding.");
        }}/>
      <Segmented<Direction> label="Path meaning" size="sm" value={index.direction} options={meanings}
        onValueChange={direction=>apply({},root.path,direction)}/>
      <div className="sx-actions">
        <input ref={loader} hidden type="file" accept=".json,application/json" aria-label="Port file"
          onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void load(file);}}/>
        <Action onClick={()=>loader.current?.click()}>Load</Action>
        <Action onClick={()=>void save(true)} disabled={!s.rules}>Save rules</Action>
        <Action onClick={()=>void save(false)}>Save review</Action>
      </div>
    </div>
    {(note||error)&&<div className="sx-note" role={error?"alert":"status"}>{error||note}</div>}
    <div className="sx-split">
      <div className="sx-main" tabIndex={-1}>
        <div className="ports-locations">
          <label>Component
            <Select size="sm" value={part.path}
              onValueChange={choice=>apply({focus:choice,first:0})}
              options={options.map(n=>({value:n.path,label:`${n.path||"Root"} · ${n.name}`}))} />
          </label>
          <label>Scope
            <Select size="sm" value={root.path}
              onValueChange={choice=>apply({},choice)}
              options={choices.map(n=>({value:n.path,label:`${n.path||"Root"} · ${n.name}`}))} />
          </label>
        </div>
        {shape==="matrix"?<Connections v={v} apply={apply}/>:<PortChart
          key={JSON.stringify([s.focus,s.scope,s.direction,s.from,s.to,active])}
          v={v} edge={h??marked} clear={()=>{pin(undefined);hover(undefined);}}
          shape={shape} side={active} back={back}/>}
        <div className="sx-guide">
          <span>Structural paths only. Simulate to measure the response.</span>
          <SurfaceButton surface="structureLink" onClick={()=>jump(".sx-aside")}>Details ↓</SurfaceButton>
          <a className="ref" href="https://docs.admetos.si/pipes/port-context" target="_blank" rel="noreferrer">Guide</a>
        </div>
      </div>
      <PortInspector matrix={shape!=="matrix"?()=>{reset();draw("matrix");}:undefined} {...{v,tab,setTab,apply,marked}} highlight={hover} side={active}
        follow={s=>{reset();watch(s);}}
        show={rank=>{
          pin(rank);
          if(shape==="matrix")draw("layers");
          if(window.matchMedia("(max-width: 1024px)").matches)jump(".sx-main");
        }}/>
    </div>
  </div>;
}
