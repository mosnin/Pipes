"use client";

import {useEffect,useMemo,useRef,useState} from "react";
import dynamic from "next/dynamic";
import {SurfaceButton} from "@/components/ui/button";
import {Add,Subtract} from "@/components/ui/icon";
import {Segmented} from "@/components/ui/segmented";
import {useCloud} from "../../cloud/data";
import {Action} from "../../cloud/ui";
import {useStudio,Tool,message} from "../context";
import {saveFile} from "../controls";
import {within} from "@/domain/studio/format";
import {indexStructure,partition,tipCount,type Item,type Direction} from "@/domain/studio/structure/tree";
import {exportStructure,restoreStructure,fileLimit} from "@/domain/studio/structure/report";
import type {Shape} from "@/domain/studio/structure/arrange";
import {SectionDiagram,type Filter,type Look} from "./diagram";
import {Inspect,type Tab} from "./inspect";
import "./structure.css";

const Ports=dynamic(()=>import("../ports/page"),{
  loading:()=><p className="sx-empty" role="status">Loading port checks…</p>
});
const Routes=dynamic(()=>import("../separation/page"),{
  loading:()=><p className="sx-empty" role="status">Loading route tools…</p>
});
const forms=[{label:"Layers",value:"layers" as const},{label:"Rings",value:"rings" as const}];
const relations=[{label:"Wiring",value:"wiring" as const},{label:"Influence",value:"influence" as const}];
export function Structure(){
  const {a,scope,enter,selected,change:openMode}=useStudio();
  const {params}=useCloud();
  const [ports,review]=useState(()=>params.has("ports"));
  const [tracing,trace]=useState(()=>params.has("to"));
  const [shape,layout]=useState<Shape>(params.get("shape")==="rings"?"rings":"layers");
  const [direction,orient]=useState<Direction>(params.get("direction")==="influence"?"influence":"wiring");
  const [depth,setDepth]=useState(()=>{
    const d=Number(params.get("depth"));
    return Number.isInteger(d)&&d>0&&d<=33?d:3;
  });
  const [target,set]=useState(()=>({root:scope.path,focus:params.get("part")??selected.path}));
  const index=useMemo(()=>indexStructure(a,direction),[a,direction]);
  const focus=target.root===scope.path&&within(target.focus,scope.path)&&index.paths.has(target.focus)?target.focus:scope.path;
  const view=useMemo(()=>partition(index,scope.path,{depth,focus}),[index,scope.path,depth,focus]);
  const [tab,change]=useState<Tab>("parts");
  const [filter,match]=useState<Filter>("all");
  const [query,searchFor]=useState("");
  const [zoom,resize]=useState(1);
  const [link,pin]=useState<{view:typeof view;id:number}>();
  const [show,connect]=useState(true);
  const bundle=link?.view===view&&show?link.id:undefined;
  const [look,point]=useState<Look>({});
  const [issue,warn]=useState("");
  const [note,tell]=useState("");
  const loader=useRef<HTMLInputElement>(null);
  const action=useRef(0);
  const scroller=useRef<HTMLDivElement>(null);
  useEffect(()=>()=>{action.current++;},[a,scope.path]);
  function reset(){
    action.current++;point({});warn("");tell("");
  }
  function visit(key:Tab,next:Filter="all"){
    pin(undefined);point({});change(key);match(next);
    if(key==="connections")connect(true);
  }
  function inspect(id:number){
    searchFor("");visit("connections");
    pin({view,id});
    scroller.current?.querySelector(".sx-aside")?.scrollTo(0,0);
  }
  function jump(where:string){
    const target=scroller.current?.querySelector<HTMLElement>(where);
    target?.scrollIntoView({block:"start"});
    target?.focus({preventScroll:true});
  }
  function search(q:string){
    searchFor(q);
    visit("parts");
  }
  function choose(n:Item,boundary=scope.path){
    reset();search("");
    const path=within(n.path,boundary)?boundary:"";
    if(path!==scope.path)enter(path,"Structure");
    set({root:path,focus:n.path});
    if(n.kind!=="system")visit("connections");
    scroller.current?.querySelector(".sx-aside")?.scrollTo(0,0);
  }
  function levels(step:number){
    reset();
    const next=Math.min(view.root.height,depth)+step;
    setDepth(Math.max(1,Math.min(next,33)));
  }
  async function save(){
    reset();
    const token=action.current;
    try{
      const result=await exportStructure(view);
      if(token!==action.current)return;
      saveFile("fabric1-structure.json",JSON.stringify(result));
      tell("Saved the view. Keep the source system with it.");
    }catch(err){if(token===action.current)warn(message(err));}
  }
  async function load(file:File){
    reset();
    const token=action.current;
    try{
      if(file.size>fileLimit)throw Error("Choose a structure file up to 3 MiB.");
      const parsed=await restoreStructure(a,await file.text());
      if(token!==action.current)return;
      orient(parsed.index.direction);setDepth(parsed.level);resize(1);connect(true);
      choose(parsed.focus,parsed.root.path);
      tell("View checked against this system revision.");
    }catch(err){
      if(token===action.current)warn(err instanceof SyntaxError?"Choose a valid JSON structure file.":message(err));
    }
  }
  const {root}=view;
  const selectedLevel=Math.min(root.height,depth);
  const busy=look.item&&index.items[look.item.id]!==look.item;
  if(ports)return <Ports key={scope.path} selection={focus}
    back={n=>{review(false);if(n)choose(n);}}/>;
  if(tracing)return <Routes key={scope.path} selection={focus} shape={shape}
    back={n=>{trace(false);if(n)choose(n);}}/>;
  return <div ref={scroller} className="sx" role="region" aria-label="System structure">
    <div className="sx-tools">
      <Segmented<Shape> size="sm" value={shape} label="Hierarchy layout" options={forms} onValueChange={v=>{layout(v);resize(1);}}/>
      <Segmented<Direction> size="sm" value={direction} label="Link meaning" options={relations} onValueChange={v=>{reset();orient(v);}}/>
      <div className="sx-depth">
        <Tool title="Show fewer levels" disabled={selectedLevel<=1} onClick={()=>levels(-1)}><Subtract/></Tool>
        <span>Depth {selectedLevel} / {root.height}</span>
        <Tool title="Show more levels" disabled={selectedLevel>=root.height} onClick={()=>levels(1)}><Add/></Tool>
      </div>
      <div className="sx-actions">
        <Action onClick={()=>{reset();review(true);}}>Port checks</Action>
        <Action onClick={()=>openMode("Contracts")}>Port contracts</Action>
        <Action onClick={()=>openMode("Wiring")}>Wiring</Action>
        {a.book.definitions.some(v=>v.modes)&&<>
          <Action onClick={()=>openMode("Modes")}>Installed modes</Action>
          <Action onClick={()=>openMode("Scale")}>Joint capacity</Action>
        </>}
        <Action className="sx-route-open" onClick={()=>{reset();trace(true);}}>Trace routes</Action>
        <Action onClick={()=>loader.current?.click()}>Load view</Action>
        <input ref={loader} hidden type="file" accept=".json,application/json" aria-label="Structure file"
          onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void load(file);}}/>
        <Action onClick={()=>void save()}>Save view</Action>
      </div>
    </div>
    {(issue||note)&&<div className="sx-note" role={issue?"alert":"status"}>{issue||note}</div>}
    <div className="sx-split">
      <div className="sx-main">
        <div className="sx-legend">
          <span>{tipCount(root)} {tipCount(root)===1?"leaf":"leaves"} · {view.drawn} drawn · {view.folded} folded</span>
          <div>
            <span className="sx-key"><i className="sx-in"/> In <i className="sx-out"/> Out</span>
            <SurfaceButton surface="structureText" aria-pressed={show} onClick={()=>{connect(!show);pin(undefined);}}>{show?"Hide links":"Show links"}</SurfaceButton>
          </div>
        </div>
        <SectionDiagram {...{view,shape,filter,show,choose,zoom,bundle,inspect}} look={busy?{}:look}/>
        <div className="sx-bottom">
          <SurfaceButton surface="structureText" onClick={()=>choose(root)} disabled={root===view.focus&&!query}>Select root</SurfaceButton>
          <SurfaceButton surface="structureLink" onClick={()=>jump(".sx-aside")}>Details ↓</SurfaceButton>
          <span className="sx-space"/>
          <Tool title="Zoom out diagram" onClick={()=>resize(Math.max(1,zoom/1.5))} disabled={zoom<=1}><Subtract/></Tool>
          <SurfaceButton surface="structureText" onClick={()=>resize(1)} aria-label="Fit structure">{Math.round(zoom*100)}%</SurfaceButton>
          <Tool title="Zoom in diagram" onClick={()=>resize(Math.min(4,zoom*1.5))} disabled={zoom>=4}><Add/></Tool>
        </div>
        <div className="sx-guide">
          <span>{shape==="layers"?"Width":"Angle"} counts terminal parts, including empty systems.
            {view.levels>selectedLevel?" The selected branch opens beyond the depth limit.":""}</span>
          <a className="ref" href="https://docs.admetos.si/pipes/structure" target="_blank" rel="noreferrer">Guide</a>
        </div>
      </div>
      <Inspect {...{view,tab,filter,look,point,choose,visit,query,search,bundle}} back={()=>jump(".sx-graphic")} open={n=>{choose(n,n.path);resize(1);}}/>
    </div>
  </div>;
}
