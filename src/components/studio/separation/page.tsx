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
import {analyzeCauses,modes,type Causes,type Mode} from "@/domain/studio/separation/causes";
import {exportCauses,restoreCauses,format} from "@/domain/studio/separation/cause-report";
import {canonicalJson} from "@/domain/runs/version";
import {example} from "@/domain/studio/examples";
import {twinSupply} from "@/domain/studio/separation/twins";
import {prepareProtection,type ProtectionStudy} from "@/domain/studio/separation/plans";
import {maxControls} from "@/domain/studio/separation/protect";
import {format as protectionFormat,restoreProtection} from "@/domain/studio/separation/protection-report";
import {ProtectionDesk} from "./protection";
import {Exposure} from "./exposure";
import type {Lab} from "./cause-view";
import {SectionDiagram,type Overlay} from "../structure/diagram";
import {Endpoints,Review} from "./review";
import {marked,type Panel} from "./selection";
import "./separation.css";

const forms=[{label:"Layers",value:"layers" as const},{label:"Rings",value:"rings" as const}];
const meaning=[{label:"Wiring",value:"wiring" as const},{label:"Influence",value:"influence" as const}];
const causeForms=[...forms,{label:"Coverage",value:"coverage" as const}];
type SavedModel={basis:Mode;values:Partial<Record<Mode,Causes>>};
type Models={a:Structure["a"];scope:string;items:Partial<Record<Direction,SavedModel>>};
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
  const [matrix,showMatrix]=useState(params.get("shape")==="coverage");
  const causeMode=modes.find(m=>m===params.get("cause"));
  const [direction,orient]=useState<Direction>(params.get("direction")==="wiring"?"wiring":"influence");
  const index=useMemo(()=>indexStructure(a,direction),[a,direction]);
  const root=index.paths.get(scope.path)!;
  const automatic=useMemo(()=>defaults(index,scope.path,selection),[index,scope.path,selection]);
  const [choice,set]=useState(()=>{
    const depth=Number(params.get("depth"));
    return {a,focus:params.get("from")??automatic.focus,to:params.get("to")??automatic.to,
      depth:depth>0&&depth<=33&&Number.isInteger(depth)?depth:1,omit:[] as number[],prior:undefined as number[]|undefined};
  });
  const input=useMemo(()=>choice.a===a?choice:{a,...automatic,depth:1,omit:[] as number[],prior:undefined},[a,choice,automatic]);
  const result=useMemo(()=>{
    if(root.variables<2)return {error:"This boundary has fewer than two quantities. Open a parent or add another part to trace a route."};
    const {focus,to,depth,omit}=input;
    try{return {r:analyzeRoutes(index,scope.path,{focus,to,depth,omit})};}
    catch(e){return {error:message(e)};}
  },[input,index,root,scope.path]);
  const {r}=result;
  const [state,update]=useState<{study:typeof r;panel:Panel}>();
  const panel=useMemo<Panel>(()=>state&&state.study===r?state.panel:
    {tab:(state?state.panel.tab==="causes":!!causeMode)?"causes":r?.gap?"folds":"paths"},[state,r,causeMode]);
  // A wire rank is local to a revision, direction and boundary. Retain
  // independent assumptions when the reviewer switches diagram meaning.
  const [cooling]=useState(()=>params.get("protection")==="cooling"&&params.get("example")==="transfers"&&
    causeMode==="custom"&&direction==="influence"&&scope.path===""&&r?.from.path==="primary"&&r.to.path==="loss"&&
    canonicalJson(a.book)===canonicalJson(example("transfers")));
  const [models,configure]=useState<Models>({a,scope:scope.path,items:{[direction]:{basis:causeMode??"source",
    values:cooling?{custom:twinSupply.causes}:{}}}});
  const stored=models.a===a&&models.scope===scope.path?models.items:{};
  const active=stored[direction];
  const basis=active?.basis??"source";
  const options=active?.values[basis];
  const c=useMemo(()=>r&&panel.tab==="causes"?analyzeCauses(r,options??{mode:basis}):undefined,[r,panel.tab,options,basis]);
  type PlanSession={input:typeof input;options?:Causes;study:ProtectionStudy;show:boolean;key:number};
  function beginPlan(model:NonNullable<typeof c>){
    // Large studies need an explicit shortlist of changes.
    const controls=model.summary.eligible>maxControls?[]:undefined;
    return prepareProtection(model,{tolerance:1,controls});
  }
  const [work,plan]=useState<PlanSession|undefined>(()=>{
    if(!c||!cooling&&params.get("protection")!=="unit")return;
    return {input,options,study:cooling?prepareProtection(c,twinSupply.protection):beginPlan(c),show:true,key:0};
  });
  const current=c&&work?.input===input&&work.options===options&&work.study.c.r.index.direction===direction&&
    work.study.c.r.view.root.path===scope.path&&work.study.c.options.mode===basis?work:undefined;
  const coverage=!!c&&matrix;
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
    const value={...input,prior:next.omit?undefined:input.prior,...next};
    set(value);
    return value;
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
  function apply(model:Causes,event?:number){
    if(!r)return false;
    try{
      const valid=analyzeCauses(r,model).options;
      const values=active?.values;
      clear();
      configure({a,scope:scope.path,items:{...stored,[direction]:{basis:valid.mode,values:{...values,[valid.mode]:valid}}}});
      visit({tab:"causes",event});
      return true;
    }catch(e){warn(message(e));return false;}
  }
  const lab:Lab|undefined=c&&r?{
    c,optionsKey:options,apply,visit,panel,point,
    protect:()=>{
      clear();
      try{
        plan(current?{...current,show:true}:{input,options,study:beginPlan(c),show:true,key:seq.current});
      }catch(e){warn(message(e));}
    },
    mode:mode=>{
      const existing=active?.values[mode];
      apply(existing??{mode});
    },
    preview:()=>change({prior:[...r.omit],omit:[...r.omit,...c.result.removed]}),
    cancel:input.prior?()=>change({omit:input.prior}):undefined
  }:undefined;
  const pins=useMemo(()=>{
    if(!r)return [];
    if(!c)return marked(r,panel);
    if(panel.event!==undefined)return c.groups[panel.event]?.wires??[];
    if(panel.charge!==undefined)return c.result.charges[panel.charge]?.path??[];
    return c.result.survivor.length?c.result.survivor:c.result.removed;
  },[r,panel,c]);
  const layers=Math.min(input.depth,root.height);
  const mode=c?(panel.charge!==undefined||c.result.survivor.length&&panel.event===undefined?"route":"cut"):panel.tab==="folds"?"apparent":panel.tab==="cuts"?"cut":"route";
  const overlay:Overlay|undefined=r?{target:r.to,marked:new Set(panel.tab==="wires"&&panel.group==="all"&&panel.rank===undefined?[]:pins),
    omitted:r.omit,mode,gap:panel.tab==="folds"?r.gap?.cell:undefined}:undefined;
  async function save(){
    if(!r)return;
    clear();
    const stamp=seq.current;
    try{
      const file=c?await exportCauses(c):await exportRoutes(r);
      if(stamp!==seq.current)return;
      saveFile(c?"fabric1-causes.json":"fabric1-routes.json",JSON.stringify(file));
      tell(c?"Saved the applied causes and result. Keep the source system with it.":"Saved the route study. Keep the source system with it.");
    }catch(e){if(stamp===seq.current)warn(message(e));}
  }
  async function load(file:File){
    clear();
    const stamp=seq.current;
    try{
      if(file.size>maxFile)throw Error("Choose a route study up to 2 MiB.");
      const text=await file.text();
      const kind=JSON.parse(text)?.format;
      const protection=kind===protectionFormat?await restoreProtection(a,text):undefined;
      const entry=protection?.c??(kind===format?await restoreCauses(a,text):undefined);
      const saved=entry?.r??await restoreRoutes(a,text);
      if(stamp!==seq.current)return;
      if(saved.view.root.path!==scope.path)throw Error("Open the saved system boundary first.");
      const value=change({focus:saved.from.path,to:saved.to.path,depth:saved.view.level,omit:[...saved.omit]});
      plan(protection?{input:value,options:entry?.options,study:protection,show:true,key:seq.current}:undefined);
      orient(saved.index.direction);resize(1);
      if(entry){
        const {options}=entry;
        const d=saved.index.direction;
        configure({a,scope:scope.path,items:{...stored,[d]:{basis:options.mode,values:{...stored[d]?.values,[options.mode]:options}}}});
      }
      update({study:undefined,panel:{tab:entry?"causes":"paths"}});
      tell(protection?"Protection settings, costs and route evidence checked against this revision.":entry?"Causes, bounds and affected wires checked against this revision.":"Routes and minimum cuts checked against this revision.");
    }catch(e){if(stamp===seq.current)warn(e instanceof SyntaxError?"Choose valid JSON.":message(e));}
  }
  if(current?.show)return <ProtectionDesk key={current.key} x={current.study} load={load} note={note} issue={issue}
    clear={clear} back={()=>{clear();plan({...current,show:false});}}
    change={study=>{clear();plan({...current,study});}}/>;
  const high=c?(coverage?"Path coverage":panel.event!==undefined?"Event membership":panel.charge!==undefined?"Charged path":c.result.survivor.length?"Surviving path":"Affected wires"):mode==="cut"?"Minimum cut":mode==="apparent"?"Diagram route":panel.tab==="pairs"?"Paired wires":
    panel.tab==="wires"?"Wire inspection":panel.route!==undefined?"Route "+(panel.route+1):"Resolved routes";
  return <div className="sx rx" ref={host} role="region" aria-label="Route separation">
    <div className="sx-tools">
      <Action onClick={()=>back(r?.from)}>← Structure</Action>
      <Segmented<Shape|"coverage"> label="Hierarchy layout" size="sm" value={coverage?"coverage":shape} options={c?causeForms:forms}
        onValueChange={v=>{showMatrix(v==="coverage");if(v!=="coverage")layout(v);resize(1);}}/>
      <Segmented<Direction> label="Link meaning" size="sm" value={direction} options={meaning}
        onValueChange={d=>{change({omit:[]});orient(d);if(input.omit.length)tell("Restored all wires for the new direction.");}}/>
      {!coverage&&<div className="sx-depth">
        <Tool title="Show fewer levels" disabled={layers<=1} onClick={()=>change({depth:layers-1})}><Subtract/></Tool>
        <span>Depth {layers} / {root.height}</span>
        <Tool title="Show more levels" disabled={layers>=root.height} onClick={()=>change({depth:layers+1})}><Add/></Tool>
      </div>}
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
        {c&&coverage?<Exposure c={c} panel={panel} choose={id=>visit({tab:"causes",event:id===panel.event?undefined:id})}/>:
        <SectionDiagram view={r.view} {...{shape,zoom,overlay}} show look={{edge}} filter="all"
          choose={n=>select(pick??"to",n)} inspect={id=>visit({tab:"wires",bundle:id})}/> }
        <div className="sx-bottom">
          {coverage?<SurfaceButton surface="structureText" onClick={()=>showMatrix(false)}>Show diagram</SurfaceButton>:<SurfaceButton surface="structureText" onClick={()=>arm(pick?undefined:"from")}>{pick?"Cancel":"Pick start"}</SurfaceButton>}
          <SurfaceButton surface="structureLink" onClick={()=>jump(".sx-aside")}>Details ↓</SurfaceButton>
          <span className="sx-space"/>
          {!coverage&&<><Tool title="Zoom out diagram" onClick={()=>resize(Math.max(1,zoom/1.5))} disabled={zoom<=1}><Subtract/></Tool>
          <SurfaceButton surface="structureText" onClick={()=>resize(1)} aria-label="Fit structure">{Math.round(zoom*100)}%</SurfaceButton>
          <Tool title="Zoom in diagram" onClick={()=>resize(Math.min(4,zoom*1.5))} disabled={zoom>=4}><Add/></Tool></>}
        </div>
        <div className="sx-guide">
          <span>{coverage?"Choose a cause to inspect its wires.":pick?"Choose the "+(pick==="from"?"start":"destination")+" on the diagram or in the list.":
            "Click a part to set the destination. Click a line to inspect its wires."}</span>
          <a className="ref" href={"https://docs.admetos.si/pipes/"+(c?"causes":"separation")} target="_blank" rel="noreferrer">Guide</a>
        </div>
      </div>
      <Review {...{r,panel,visit,point,lab}} marked={pins} omit={omit=>change({omit})}
        back={()=>jump(".sx-graphic")} expand={()=>change({depth:root.height})}/>
    </div>}
  </div>;
}
