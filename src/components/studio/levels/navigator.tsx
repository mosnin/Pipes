"use client";

import {useRef,useState} from "react";
import {Action} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {ChevronRight,ChevronDown} from "@/components/ui/icon";
import {layerDiagram} from "@/domain/studio/exchange";
import {within} from "@/domain/studio/format";
import {exportLevels,restoreLevels,fileLimit} from "@/domain/studio/levels/report";
import {describe} from "@/domain/studio/projection";
import {unitOf} from "@/domain/studio/evaluate";
import {reading,useStudio} from "../context";
import {saveFile} from "../controls";
import "./levels.css";

export function LevelPanel(){
  const {a,scope,levels,plot,report,step,select,enter}=useStudio();
  const {view,index,cap,issue,warn,focus,choose,locate,pin,release,fold,reset}=levels;
  const [query,search]=useState("");
  const [take,page]=useState(28);
  const [note,say]=useState("");
  const loader=useRef<HTMLInputElement>(null);
  if(!view)return <div className="st-block">
    <h2>Map levels</h2><p>Show the parts that matter while retaining the surrounding systems.</p>
    <Action onClick={reset}>Choose levels</Action>
  </div>;
  const {totals,request,opened,minimumCost,hidden}=view;
  const {priority,budget}=request;
  const pins=new Set(request.pin),folded=new Set(request.fold);
  const fixed=[...pins,...folded];
  const names=new Set(view.layer.marks.map(v=>v.path));
  const term=query.trim().toLowerCase();
  const match=(...words:string[])=>!term||words.some(v=>v.toLowerCase().includes(term));
  const systems=index.tree.slice(1).filter(({scope:s})=>term?
    match(s.path,s.definition.id,s.name,s.definition.name):names.has(s.path)||opened.has(s.path));
  const variables=term?[...a.variables.values()].filter(v=>
    within(v.path,scope.path)&&match(v.path,v.part.name)):[];
  const count=systems.length+variables.length;
  const options=[["checks","Checks"],["links","Links"],["manual","Manual"]] as const;
  function clear(){search("");page(28);say("");reset();}
  async function save(){
    if(!view)return;
    try{
      const packet=await exportLevels(index,view);
      saveFile("fabric1-map.json",JSON.stringify(packet));
    }catch{warn("Choose a smaller boundary to save the map.");}
  }
  async function open(file:File){
    say("");
    try{
      if(file.size>fileLimit)throw Error("Use a map file up to 6 MiB.");
      const result=await restoreLevels(index,await file.text());
      levels.restore(result);search("");page(28);say("Restored and checked against this revision.");
    }catch(e){warn(e instanceof Error&&!(e instanceof SyntaxError)?e.message:"Choose an exported Fabric1 map.");}
  }
  function inspect(id:string){
    locate(id);
    if(a.variables.has(id))plot(id);
  }
  function togglePin(id:string,active:boolean){
    if(active){release(id);return;}
    if(pin(id)&&a.variables.has(id))plot(id);
  }
  function control(id:string,empty=false){
    const active=pins.has(id)||folded.has(id);
    return !empty&&<SurfaceButton aria-label={(active?"Release ":"Pin ")+id} aria-pressed={active}
      title={active?"Remove the override":"Keep the path open"} surface="levelPin"
      onClick={()=>togglePin(id,active)}>{pins.has(id)?"Pinned":folded.has(id)?"Folded":"Pin"}</SurfaceButton>;
  }
  return <section className="flv" aria-label="Map levels">
    <div className="st-block flv-top">
      <div className="st-strip">
        <h2>Map levels</h2>
        <div className="st-actions">
          <SurfaceButton surface="levelReturn" onClick={()=>{
            document.querySelector(".studio .st-body")?.scrollTo(0,0);
          }}>Back to map</SurfaceButton>
          <SurfaceButton onClick={clear}>Reset</SurfaceButton>
        </div>
      </div>
      <div className="flv-select" role="group" aria-label="Detail priority">
        {options.map(([key,label])=><SurfaceButton key={key} aria-pressed={priority===key}
          onClick={()=>choose({priority:key})}>{label}</SurfaceButton>)}
      </div>
      <div className="st-strip">
        <label htmlFor="flv-limit">Point limit</label>
        <strong data-level="used">{totals.points} / {budget}</strong>
      </div>
      <Input density="compact" id="flv-limit" type="range" step={1} min={Math.max(1,minimumCost)} max={cap} value={budget}
        onChange={e=>choose({budget:e.target.valueAsNumber})}/>
      <div className="flv-facts" aria-live="polite" aria-atomic="true">
        <div><small>Checks in view</small><strong data-level="checks">{totals.checks} / {totals.allChecks}</strong></div>
        <div><small>Links in view</small><strong data-level="shown">{totals.shown}</strong></div>
        <div><small>Inside folds</small><strong data-level="internal">{totals.internal}</strong></div>
      </div>
      <p>{priority==="manual"?"Only pinned paths stay open.":priority==="checks"?
        "Show as many measured checks as possible, then connections.":"Show as many local connection definitions as possible, then measured checks."}
        {" "}Pins can raise the limit.</p>
      {totals.boundary>0&&<small>{totals.boundary} connections cross or are defined outside this boundary.</small>}
      {!!issue&&<p role="alert" className="flv-issue">{issue}</p>}
    </div>
    {fixed.length>0&&<div className="st-block flv-fixes">
      <div className="st-strip">
        <h3>Overrides · {fixed.length}</h3>
        <SurfaceButton onClick={()=>choose({pin:[],fold:[]})}>Release all</SurfaceButton>
      </div>
      {fixed.map(id=><div className="flv-fixed" key={id}>
        <SurfaceButton title={id} surface="levelKey" onClick={()=>inspect(id)}>{id}</SurfaceButton>
        <SurfaceButton aria-label={"Remove override "+id} onClick={()=>release(id)}>{pins.has(id)?"Unpin":"Unfold"}</SurfaceButton>
      </div>)}
    </div>}
    <div className="st-block flv-tree">
      <Input value={query} placeholder="Find a system or part" aria-label="Find a system or part"
        autoComplete="off" onChange={e=>{search(e.target.value);page(28);}}/>
      <div className="st-strip"><h3>{term?"Matches":"Systems"} · {count}</h3>
        {term&&<SurfaceButton onClick={()=>{search("");page(28);}}>Clear search</SurfaceButton>}
      </div>
      {systems.slice(0,take).map(({scope:s,depth,variables:n})=>{
        const {path,name}=s;
        const expanded=opened.has(path),visible=names.has(path);
        const empty=s.definition.parts.length===0;
        const count=hidden.get(path)??0;
        return <div className="flv-row" key={path} data-focus={focus===path}
          style={{paddingLeft:term?0:Math.min(4,depth-1)*10}}>
          <SurfaceButton surface="levelToggle" disabled={empty} aria-expanded={expanded}
            aria-label={(expanded?"Fold ":"Expand ")+path} onClick={()=>expanded?fold(path):pin(path)}>
            {expanded?<ChevronDown/>:<ChevronRight/>}
          </SurfaceButton>
          <SurfaceButton surface="levelLabel" title={path+" · "+s.definition.name}
            aria-label={"Highlight "+path} aria-pressed={focus===path} onClick={()=>inspect(path)}>
            <span>{name}</span><small>{term?path:expanded?n+" variables":visible?count+" internal links":"Inside fold"}</small>
          </SurfaceButton>
          {control(path,empty)}
        </div>;
      })}
      {variables.slice(0,Math.max(0,take-systems.length)).map(({path,part})=>
        <div className="flv-row" key={path} data-focus={focus===path}>
          <SurfaceButton surface="levelLabel" title={path} aria-label={"Highlight "+path}
            aria-pressed={focus===path} onClick={()=>inspect(path)}>
            <span>{part.name}</span><small>{path}</small>
          </SurfaceButton>
          {control(path)}
        </div>)}
      {count>take&&<SurfaceButton onClick={()=>page(take+28)}>Show more</SurfaceButton>}
      {!count&&<p>{term?"No matching systems or parts.":"No nested systems at this boundary."}</p>}
    </div>
    {focus&&<div className="st-block flv-detail">
      <h3>{describe(a,focus)}</h3>
      <span className="flv-key">{focus}</span>
      {report?.run.series[focus]&&<strong>{reading(report.run.series[focus][step],unitOf(a,focus))}</strong>}
      <div className="st-actions">
        <Action onClick={()=>locate(focus)}>Clear highlight</Action>
        <Action onClick={()=>select(focus)}>Inspect</Action>
        {a.scopes.has(focus)&&<Action onClick={()=>enter(focus)}>Enter system</Action>}
      </div>
    </div>}
    <div className="st-block flv-files">
      <div className="st-strip"><h3>Map files</h3>
        <a className="ref" href="https://docs.admetos.si/pipes/map-levels" target="_blank" rel="noreferrer">Guide</a>
      </div>
      <div className="st-actions">
        <Action onClick={()=>void save()}>Save map</Action>
        <Action onClick={()=>loader.current?.click()}>Load map</Action>
        <Action onClick={()=>saveFile("fabric1-map.mmd",layerDiagram(a,view.layer),"text/plain")}>Mermaid</Action>
        <input type="file" hidden accept=".json,application/json" aria-label="Choose map file" ref={loader}
          onChange={e=>{const item=e.target.files?.[0];e.target.value="";if(item)void open(item);}}/>
      </div>
      <p>Files include names and connections. Load a map against the same system revision. Saving a view leaves the system unchanged.</p>
      {!!note&&<p role="status">{note}</p>}
    </div>
  </section>;
}
