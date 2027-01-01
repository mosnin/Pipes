"use client";

import {useEffect,useMemo,useRef,useState} from "react";
import {prepareProtection,type ProtectionStudy} from "@/domain/studio/separation/plans";
import {exportProtection} from "@/domain/studio/separation/protection-report";
import {protectedEvents} from "@/domain/studio/separation/protect";
import {contains,partition} from "@/domain/studio/structure/tree";
import {Action} from "../../cloud/ui";
import {Segmented} from "@/components/ui/segmented";
import {SurfaceButton} from "@/components/ui/button";
import {Add,Subtract} from "@/components/ui/icon";
import {Tool,message} from "../context";
import {saveFile} from "../controls";
import {SectionDiagram} from "../structure/diagram";
import {ControlMatrix,spend,type Target} from "./protect-matrix";
import {PlanInspector,type Changes,type Request} from "./protect-inspect";
import "./protection.css";

type Props={x:ProtectionStudy;back:()=>void;change:(x:ProtectionStudy)=>void;load:(file:File)=>Promise<void>;
  note:string;issue:string;clear:()=>void};
const layouts=[{label:"Compare",value:"compare" as const},{label:"Layers",value:"layers" as const},{label:"Rings",value:"rings" as const}];
type Layout=typeof layouts[number]["value"];
type Mark={name:string;wires:number[]};

function trace(x:ProtectionStudy,t:Target,before:boolean){
  const {problem,plan}=x;
  const duty=t.kind==="route"?t.id:t.kind==="loss"?plan.obstacles[t.id]?.duty??0:0;
  if(t.kind==="loss")return {duty,mode:"cut" as const,label:"Loss crossing",ranks:plan.obstacles[t.id]?.crossing??[]};
  if(t.kind==="control"){
    const row=problem.controls[t.id];
    return {duty,mode:"route" as const,label:"Control targets",ranks:row?
      [...new Set([...row.wires,...row.events.flatMap(k=>problem.events[k].wires)])]:[]};
  }
  const row=(before?plan.before:plan.after)[duty];
  if(row.survivor.length)return {duty,mode:"route" as const,label:"Surviving path",ranks:row.survivor};
  const events=protectedEvents(problem,before?problem.controls.flatMap((v,i)=>v.state==="required"?[i]:[]):plan.selected);
  return {duty,mode:"cut" as const,label:row.events.length?"Cut wires":"No witness wires",
    ranks:[...new Set(row.events.flatMap(k=>events[k].wires))]};
}
function initial(x:ProtectionStudy):Target{
  const loss=x.plan.obstacles.findIndex(o=>!o.options.length);
  if(loss>=0)return {kind:"loss",id:loss};
  return {kind:"route",id:0};
}

export function ProtectionDesk({x,back,change,load,note,issue,clear}:Props){
  const {c,plan,summary:s}=x;
  const {index,view:base,omit}=c.r;
  const [layout,show]=useState<Layout>("compare");
  const [level,depth]=useState(base.level);
  const [zoom,resize]=useState(1);
  const [focus,select]=useState<Target>(()=>initial(x));
  const [draft,set]=useState<Changes>();
  const [mark,highlight]=useState<Mark>();
  const [edge,point]=useState<number>();
  const [before,prior]=useState(!plan.after.length);
  const [error,warn]=useState("");
  const [reply,saved]=useState("");
  const loader=useRef<HTMLInputElement>(null);
  const host=useRef<HTMLDivElement>(null);
  const guard=useRef(0);
  useEffect(()=>()=>{guard.current++;},[x]);
  const chosen=useMemo(()=>trace(x,focus,before),[x,focus,before]);
  const pair=x.pairs[chosen.duty];
  const view=useMemo(()=>partition(index,base.root.path,{focus:pair.focus,depth:level},pair.to),[index,base.root.path,pair,level]);
  const compare=layout==="compare";
  const ranks=mark?.wires??chosen.ranks;
  const layers=Math.min(level,base.root.height);
  const mode=mark?"route":chosen.mode;
  function jump(where:string){
    const el=host.current?.querySelector<HTMLElement>(where);
    el?.scrollIntoView({block:"start"});el?.focus({preventScroll:true});
  }
  function reset(){
    clear();guard.current++;warn("");saved("");highlight(undefined);point(undefined);
  }
  function home(){
    host.current?.querySelector(".rx-review")?.scrollTo(0,0);
  }
  function edit(value?:Changes){
    reset();set(value);home();
  }
  function choose(target:Target){
    edit();select(target);prior(!plan.after.length);
  }
  function phase(value:boolean){reset();prior(value);}
  const apply:Request=(q,target)=>{
    reset();
    try{
      const result=prepareProtection(c,q);
      change(result);set(undefined);
      select(target??initial(result));prior(!result.plan.after.length);
      if(target)home();
    }catch(e){warn(message(e));home();}
  };
  function map(){
    if(compare)show("layers");
    requestAnimationFrame(()=>jump(".sx-graphic"));
  }
  async function save(){
    reset();
    const step=guard.current;
    try{
      const result=await exportProtection(x);
      if(step!==guard.current)return;
      saveFile("fabric1-protection.json",JSON.stringify(result));
      saved("Saved the plan and route evidence. Keep the original system revision with it.");
    }catch(e){if(step===guard.current)warn(message(e));}
  }
  return <div ref={host} className="sx rx px" role="region" aria-label="Protection planning">
    <div className="sx-tools">
      <Action onClick={back}>← Causes</Action>
      <Segmented<Layout> label="Protection view" size="sm" options={layouts} value={layout}
        onValueChange={key=>{show(key);resize(1);highlight(undefined);}}/>
      {!compare&&<div className="sx-depth">
        <Tool title="Show fewer levels" disabled={layers<=1} onClick={()=>{highlight(undefined);depth(layers-1);}}><Subtract/></Tool>
        <span>Depth {layers} / {base.root.height}</span>
        <Tool title="Show more levels" disabled={layers>=base.root.height} onClick={()=>{highlight(undefined);depth(layers+1);}}><Add/></Tool>
      </div>}
      <div className="sx-actions">
        <Action onClick={()=>loader.current?.click()}>Load study</Action>
        <input type="file" ref={loader} hidden aria-label="Route study file" accept=".json,application/json"
          onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file){reset();void load(file);}}}/>
        <Action disabled={!!draft} onClick={()=>void save()}>Save plan</Action>
      </div>
    </div>
    {(issue||note||reply)&&<div className="sx-note" role={issue?"alert":"status"}>{issue||note||reply}</div>}
    <div className="sx-split">
      <div className="sx-main">
        <div className="px-heading" aria-live="polite">
          <strong>{compare?(s.status==="optimal"?"Minimum cost "+s.upper:s.status==="bounded"?"Cost range "+spend(x):
            s.status==="impossible"?"No feasible plan":"Feasibility unknown"):pair.focus+" → "+pair.to}</strong>
          <span>{compare?(s.protected?s.protected+" of "+s.duties+" routes protected":s.duties+(s.duties===1?" route":" routes")+" to protect"):
            <span className="rx-tone" data-mode={mode}>{mark?mark.name:chosen.label} · {ranks.length}</span>}</span>
        </div>
        {compare?<ControlMatrix x={x} focus={focus} choose={target=>{
          choose(target);
          if(host.current&&host.current.clientWidth<=795)jump(".sx-aside");
        }}/>:<SectionDiagram view={view} shape={layout} zoom={zoom}
          overlay={{target:index.paths.get(pair.to)!,marked:new Set(ranks),omitted:omit,mode}} show filter="all" look={{edge}}
          choose={n=>highlight({name:n.path||n.name,wires:c.r.edges.filter(e=>contains(n,e.from)||contains(n,e.to)).map(e=>e.rank)})}
          inspect={id=>highlight({name:"Link group",wires:view.groups[id].edges.map(e=>e.rank)})}/>}
        <div className="sx-bottom">
          {mark?<SurfaceButton surface="structureText" onClick={()=>highlight(undefined)}>Clear highlight</SurfaceButton>:
            <span>{s.obstacles} losses · {s.required} required · {s.excluded} excluded</span>}
          <SurfaceButton surface="structureLink" onClick={()=>jump(".sx-aside")}>Details ↓</SurfaceButton>
          <span className="sx-space"/>
          {!compare&&<><Tool title="Zoom out diagram" onClick={()=>resize(Math.max(1,zoom/1.5))} disabled={zoom<=1}><Subtract/></Tool>
            <SurfaceButton surface="structureText" onClick={()=>resize(1)} aria-label="Fit structure">{Math.round(zoom*100)}%</SurfaceButton>
            <Tool title="Zoom in diagram" onClick={()=>resize(Math.min(4,zoom*1.5))} disabled={zoom>=4}><Add/></Tool></>}
        </div>
        <div className="sx-guide">
          <span>{compare?"Choose a route, control or loss to inspect it.":"Select a part or link to inspect its wires."}</span>
          <a className="ref" href="https://docs.admetos.si/pipes/protection" target="_blank" rel="noreferrer">Guide</a>
        </div>
      </div>
      <PlanInspector {...{x,focus,ranks,choose,edit,apply,draft,before,phase,point,map,error}} inspect={mark?.name} jump={()=>jump(".sx-main")}/>
    </div>
  </div>;
}
