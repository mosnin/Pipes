"use client";

import {useEffect,useMemo,useRef,useState} from "react";
import {Tool,useStudio,message} from "../context";
import {saveFile} from "../controls";
import {Action} from "../../cloud/ui";
import {useCloud} from "../../cloud/data";
import {Segmented} from "@/components/ui/segmented";
import {SurfaceButton} from "@/components/ui/button";
import {Add,Subtract} from "@/components/ui/icon";
import {contains,indexStructure,type Structure,type Direction,type Item} from "@/domain/studio/structure/tree";
import type {Shape} from "@/domain/studio/structure/arrange";
import {analyzeRoutes} from "@/domain/studio/separation/study";
import {exportRoutes,restoreRoutes,maxFile} from "@/domain/studio/separation/report";
import {SectionDiagram,type Overlay} from "../structure/diagram";
import {Endpoints,Review} from "./review";
import {marked,type Panel} from "./selection";
import "./separation.css";

const forms=[{label:"Layers",value:"layers" as const},{label:"Rings",value:"rings" as const}];
const meaning=[{label:"Wiring",value:"wiring" as const},{label:"Influence",value:"influence" as const}];
const titles={connected:"Connected",disconnected:"No route",folded:"Apparent route only",detour:"Connected by a detour"};
type Props={selection:string;shape:Shape;back:(selected?:Item)=>void};
type Pick="from"|"to";
function defaults(index:Structure,scope:string,selection:string){
  const root=index.paths.get(scope)!;
  const list=index.items.slice(root.id+1,root.end).filter(n=>n.variables>0);
  const selected=list.find(n=>n.path===selection);
  const other=(n:Item,c:Item)=>!contains(n,c.id)&&!contains(c,n.id);
  if(selected){
    const target=list.find(n=>other(n,selected)&&index.edges.some(e=>contains(selected,e.from)&&contains(n,e.to)))??
      list.find(n=>other(n,selected));
    if(target)return {focus:selected.path,to:target.path};
  }
  if(!scope){
    for(const [focus,to] of [["shaft","motor"],["team","sales"],["screen.first","screen.err_a"]]){
      if(index.paths.has(focus)&&index.paths.has(to))return {focus,to};
    }
  }
  const first=index.edges.find(e=>e.owner===root.id&&e.from!==e.to)??
    index.edges.find(e=>contains(root,e.owner)&&e.from!==e.to);
  if(first){
    const a=index.items[first.from],b=index.items[first.to];
    return {focus:list.find(n=>contains(n,a.id)&&!contains(n,b.id))!.path,
      to:list.find(n=>contains(n,b.id)&&!contains(n,a.id))!.path};
  }
  const parts=list.filter(n=>n.kind!=="system");
  return {focus:parts[0]?.path??"",to:parts[1]?.path??""};
}

export default function Routes({selection,shape:initial,back}:Props){
  const {a,scope}=useStudio();
  const {params}=useCloud();
  const [shape,layout]=useState<Shape>(initial);
  const [direction,orient]=useState<Direction>(params.get("direction")==="wiring"?"wiring":"influence");
  const index=useMemo(()=>indexStructure(a,direction),[a,direction]);
  const root=index.paths.get(scope.path)!;
  const automatic=useMemo(()=>defaults(index,scope.path,selection),[index,scope.path,selection]);
  const [choice,set]=useState(()=>{
    const depth=Number(params.get("depth"));
    return {a,focus:params.get("from")??automatic.focus,to:params.get("to")??automatic.to,
      depth:depth>0&&depth<=33&&Number.isInteger(depth)?depth:1,omit:[] as number[]};
  });
  const input=useMemo(()=>choice.a===a?choice:{a,...automatic,depth:1,omit:[] as number[]},[a,choice,automatic]);
  const result=useMemo(()=>{
    if(root.variables<2)return {error:"This boundary has fewer than two quantities. Open a parent or add another part to trace a route."};
    const {focus,to,depth,omit}=input;
    try{return {r:analyzeRoutes(index,scope.path,{focus,to,depth,omit})};}
    catch(e){return {error:message(e)};}
  },[input,index,root,scope.path]);
  const {r}=result;
  const [state,update]=useState<{study:typeof r;panel:Panel}>();
  const panel=useMemo<Panel>(()=>state&&state.study===r?state.panel:{tab:r?.gap?"folds":"paths"},[state,r]);
  const [pick,arm]=useState<Pick>();
  const [edge,point]=useState<number>();
  const [zoom,resize]=useState(1);
  const [note,tell]=useState("");
  const [issue,warn]=useState("");
  const seq=useRef(0);
  const loader=useRef<HTMLInputElement>(null);
  const host=useRef<HTMLDivElement>(null);
  useEffect(()=>()=>{seq.current++;},[a]);
  function clear(){
    seq.current++;tell("");warn("");point(undefined);arm(undefined);
  }
  function change(next:Partial<typeof input>){
    clear();
    set({...input,...next});
  }
  function jump(where:string){
    const el=host.current?.querySelector<HTMLElement>(where);
    el?.scrollIntoView({block:"start"});el?.focus({preventScroll:true});
  }
  function visit(view:Panel){
    point(undefined);
    arm(undefined);
    update({study:r,panel:view});
    host.current?.querySelector(".rx-review")?.scrollTo(0,0);
  }
  function select(slot:Pick,item:Item){
    if(!item.variables){warn("Choose a part with at least one quantity.");return;}
    if(!r||item===root)return;
    const other=slot==="from"?r.to:r.from;
    if(contains(item,other.id)||contains(other,item.id)){
      warn("Choose a part separate from "+other.path+". Neither endpoint can contain the other.");
      return;
    }
    change(slot==="from"?{focus:item.path}:{to:item.path});
  }
  const pins=useMemo(()=>r?marked(r,panel):[],[r,panel]);
  const layers=Math.min(input.depth,root.height);
  const mode=panel.tab==="folds"?"apparent":panel.tab==="cuts"?"cut":"route";
  const overlay:Overlay|undefined=r?{target:r.to,marked:new Set(panel.tab==="wires"&&panel.group==="all"?[]:pins),
    omitted:r.omit,mode,gap:panel.tab==="folds"?r.gap?.cell:undefined}:undefined;
  async function save(){
    if(!r)return;
    clear();
    const stamp=seq.current;
    try{
      const file=await exportRoutes(r);
      if(stamp!==seq.current)return;
      saveFile("fabric1-routes.json",JSON.stringify(file));
      tell("Saved the route study. Keep the source system with it.");
    }catch(e){if(stamp===seq.current)warn(message(e));}
  }
  async function load(file:File){
    clear();
    const stamp=seq.current;
    try{
      if(file.size>maxFile)throw Error("Choose a route study up to 2 MiB.");
      const saved=await restoreRoutes(a,await file.text());
      if(stamp!==seq.current)return;
      if(saved.view.root.path!==scope.path)throw Error("Open the saved system boundary first.");
      change({focus:saved.from.path,to:saved.to.path,depth:saved.view.level,omit:[...saved.omit]});
      orient(saved.index.direction);resize(1);
      tell("Routes and minimum cuts checked against this revision.");
    }catch(e){if(stamp===seq.current)warn(e instanceof SyntaxError?"Choose valid JSON.":message(e));}
  }
  const high=mode==="cut"?"Minimum cut":mode==="apparent"?"Diagram route":panel.tab==="pairs"?"Paired wires":
    panel.tab==="wires"?"Wire inspection":panel.route!==undefined?"Route "+(panel.route+1):"Resolved routes";
  return <div className="sx rx" ref={host} role="region" aria-label="Route separation">
    <div className="sx-tools">
      <Action onClick={()=>back(r?.from)}>← Structure</Action>
      <Segmented<Shape> label="Hierarchy layout" size="sm" value={shape} options={forms} onValueChange={v=>{layout(v);resize(1);}}/>
      <Segmented<Direction> label="Link meaning" size="sm" value={direction} options={meaning}
        onValueChange={d=>{change({omit:[]});orient(d);if(input.omit.length)tell("Restored all wires for the new direction.");}}/>
      <div className="sx-depth">
        <Tool title="Show fewer levels" disabled={layers<=1} onClick={()=>change({depth:layers-1})}><Subtract/></Tool>
        <span>Depth {layers} / {root.height}</span>
        <Tool title="Show more levels" disabled={layers>=root.height} onClick={()=>change({depth:layers+1})}><Add/></Tool>
      </div>
      <div className="sx-actions">
        <Action onClick={()=>loader.current?.click()}>Load study</Action>
        <input type="file" ref={loader} hidden aria-label="Route study file" accept=".json,application/json"
          onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void load(file);}}/>
        <Action disabled={!r} onClick={()=>void save()}>Save study</Action>
      </div>
    </div>
    {(issue||note)&&<div className="sx-note" role={issue?"alert":"status"}>{issue||note}</div>}
    {!r||!overlay?<div className="sx-empty"><p role="alert">{result.error}</p>
      {root.variables>1&&<Action onClick={()=>change({...automatic,omit:[]})}>Use available endpoints</Action>}
    </div>:<div className="sx-split">
      <div className="sx-main">
        <Endpoints {...{r,pick,arm,select}} reverse={()=>change({focus:r.to.path,to:r.from.path})}/>
        <div className="sx-legend">
          <span className="rx-verdict" data-verdict={r.verdict}>{titles[r.verdict]}</span>
          <span className="rx-tone" data-mode={mode}>{high}</span>
        </div>
        <SectionDiagram view={r.view} {...{shape,zoom,overlay}} show look={{edge}} filter="all"
          choose={n=>select(pick??"to",n)} inspect={id=>visit({tab:"wires",bundle:id})}/>
        <div className="sx-bottom">
          <SurfaceButton className="sx-text" onClick={()=>arm(pick?undefined:"from")}>{pick?"Cancel":"Pick start"}</SurfaceButton>
          <SurfaceButton className="sx-text sx-jump" onClick={()=>jump(".sx-aside")}>Details ↓</SurfaceButton>
          <span className="sx-space"/>
          <Tool title="Zoom out diagram" onClick={()=>resize(Math.max(1,zoom/1.5))} disabled={zoom<=1}><Subtract/></Tool>
          <SurfaceButton className="sx-text" onClick={()=>resize(1)} aria-label="Fit structure">{Math.round(zoom*100)}%</SurfaceButton>
          <Tool title="Zoom in diagram" onClick={()=>resize(Math.min(4,zoom*1.5))} disabled={zoom>=4}><Add/></Tool>
        </div>
        <div className="sx-guide">
          <span>{pick?"Choose the "+(pick==="from"?"start":"destination")+" on the diagram or in the list.":
            "Click a part to set the destination. Click a line to inspect its wires."}</span>
          <a className="ref" href="https://docs.admetos.si/pipes/separation" target="_blank" rel="noreferrer">Guide</a>
        </div>
      </div>
      <Review {...{r,panel,visit,point}} marked={pins} omit={omit=>change({omit})}
        back={()=>jump(".sx-graphic")} expand={()=>change({depth:root.height})}/>
    </div>}
  </div>;
}
