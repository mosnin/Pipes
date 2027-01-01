"use client";

import { useMemo, useState } from "react";
import { SurfaceButton } from "@/components/ui/button";
import { ChevronRight, ArrowRight } from "@/components/ui/icon";
import { outline, parentPath, instanceOf, type Hierarchy } from "@/domain/cloud/hierarchy";
import type { Plan } from "@/domain/cloud/plan";
import type { Project } from "@/domain/cloud/runtime";
import { CloudLink, cost, duration, short, State } from "./ui";
import "./system-levels.css";

type View=ReturnType<typeof outline>;
type Look={plan:Plan;hierarchy:Hierarchy;project?:Project};
type Navigation={path:string;visit:(path:string)=>void};
type TreeItem={path:string;name:string;count:number;row:number;col:number};
const plural=(n:number,word:string)=>n+" "+word+(n===1?"":"s");

function indexTree(h:Hierarchy,path:string) {
  const items:TreeItem[]=[];
  const siblingIndex=new Map<string,typeof h.frames>();
  for(const member of h.frames) {
    const key=parentPath(member.path);
    const children=siblingIndex.get(key)??[];
    children.push(member);
    siblingIndex.set(key,children);
  }
  function descend(parent:string,row:number,initial:number) {
    let col=initial;
    for(const frame of siblingIndex.get(parent)??[]) {
      const count=Object.keys(frame.members).length;
      items.push({path:frame.path,name:frame.name,count,row,col});
      descend(frame.path,row+1,col);
      col+=count;
    }
  }
  descend(path,1,1);
  return items;
}

function Bands({hierarchy,path,visit,size}:{hierarchy:Hierarchy;size:number}&Navigation) {
  const items=useMemo(()=>indexTree(hierarchy,path),[hierarchy,path]);
  const [hover,look]=useState<string>();
  const active=items.find(i=>i.path===hover);
  if(!items.length) return null;
  return <div className="sys-band-block">
    <div className="sys-scroll" role="group" aria-label="Nested system sizes">
      <div className="sys-band-grid" style={{gridTemplateColumns:"repeat("+size+",minmax(0,1fr))",minWidth:Math.max(220,size*12)}}>
        {items.map(i=><SurfaceButton key={i.path} surface="systemBand" aria-label={"Open instance "+i.path}
          title={i.name+" / "+i.path+" / "+plural(i.count,"task")}
          data-level={i.row%2} data-active={active && (active.path===i.path || active.path.startsWith(i.path+"."))}
          onPointerEnter={()=>look(i.path)} onPointerLeave={()=>look(undefined)}
          onFocus={()=>look(i.path)} onBlur={()=>look(undefined)}
          style={{gridRow:i.row,gridColumn:i.col+" / span "+i.count}} onClick={()=>visit(i.path)}>
          <span className="sys-full">{i.name}</span><span className="sys-abbr">{i.name.split(/\s+/).map(w=>w[0]).join("").slice(0,2).toUpperCase()}</span><span className="sys-count">{i.count}</span>
        </SurfaceButton>)}
      </div>
    </div>
    <div className="sys-caption">{active ? active.name+" / "+active.path+" / "+plural(active.count,"task"):
      "Width shows task count. Select a band to inspect its contents."}</div>
  </div>;
}

function vertices(view:View) {
  return [...view.children.map(c=>({key:c.path,name:c.name,caption:c.path})),
    ...view.local.map(t=>({key:"#"+t.id,name:t.title,caption:t.local}))];
}

function Dependencies({view,jump,matrix}:{view:View;jump:(key:string)=>void;matrix:boolean}) {
  const [selection,select]=useState("");
  const items=vertices(view);
  const byKey=new Map(items.map((v,i)=>[v.key,{...v,i}]));
  const selected=view.links.find(l=>l.from+":"+l.to===selection);
  const pair=(l:View["links"][number])=>byKey.get(l.from)!.name+" → "+byKey.get(l.to)!.name;
  const quantity=(l:View["links"][number])=>[l.data?plural(l.data,"result"):"",l.waits?plural(l.waits,"barrier"):""].filter(Boolean).join(" · ");
  if(!view.links.length) return <p className="sys-tip">No dependencies at this level.</p>;
  if(!matrix) return <details className="sys-edges" open={view.links.length<=6}>
    <summary>{plural(view.links.length,"connection")}</summary>
    {view.links.map(l=><div className="sys-edge" key={l.from+":"+l.to}>
      <div>
        <SurfaceButton onClick={()=>jump(l.from)}>{byKey.get(l.from)!.name}</SurfaceButton>
        <ArrowRight />
        <SurfaceButton onClick={()=>jump(l.to)}>{byKey.get(l.to)!.name}</SurfaceButton>
      </div>
      <small>{quantity(l)}</small>
    </div>)}
  </details>;
  return <>
    <div className="sys-matrix sys-scroll" role="group" aria-label="Dependency matrix">
      <div className="sys-matrix-grid" style={{gridTemplateColumns:"var(--sys-label) repeat("+items.length+",26px)"}}>
        <div className="sys-corner">Row needs column</div>
        {items.map(({key,name,caption},i)=><SurfaceButton key={"col"+key} surface="systemCol" title={name+" / "+caption}
          aria-label={"Column "+(i+1)+" "+name} data-active={selected?.from===key} style={{gridRow:1,gridColumn:i+2}} onClick={()=>jump(key)}>{i+1}</SurfaceButton>)}
        {items.map(({key,name,caption},i)=><SurfaceButton key={"row"+key} surface="systemTarget" title={caption}
          style={{gridRow:i+2,gridColumn:1}} data-active={selected?.to===key} onClick={()=>jump(key)}>
          <small>{i+1}</small><span>{name}</span>
        </SurfaceButton>)}
        {items.map(({key},i)=><span className="sys-diagonal" key={"cell"+key} aria-hidden="true" style={{gridRow:i+2,gridColumn:i+2}} />)}
        {view.links.map(l=><SurfaceButton key={l.from+":"+l.to} surface="systemCell"
          data-wait={!l.data} aria-pressed={l===selected} aria-label={pair(l)+" / "+quantity(l)} title={pair(l)+" / "+quantity(l)}
          style={{gridRow:byKey.get(l.to)!.i+2,gridColumn:byKey.get(l.from)!.i+2}}
          onClick={()=>select(l.from+":"+l.to)}>{l.data || "W"}{l.data>0 && l.waits>0 && "+"}</SurfaceButton>)}
      </div>
    </div>
    <p className="sys-tip" role="status">{selected ? pair(selected)+" / "+quantity(selected) :
      "Numbers count results passed. W waits without sharing answers. + includes additional barriers."}</p>
  </>;
}

type Props=Look & {matrix:boolean;initialTask?:string;pick:(id:string)=>void;selected?:string;states?:Record<string,string>};
export function SystemLevels({plan,hierarchy,project,matrix,pick,selected,initialTask,states}:Props) {
  // Selection can come from dispatch. Only an explicit task link should
  // choose the opening level. Ordinary project visits begin at the root.
  const [path,visit]=useState(() => initialTask && initialTask===selected && !project
    ? instanceOf(hierarchy,initialTask)?.path ?? "" : "");
  const view=useMemo(()=>outline(plan,hierarchy,path,project),[plan,hierarchy,path,project]);
  const {scope}=view;
  const focused=selected && instanceOf(hierarchy,selected);
  const frame=hierarchy.frames.find(f=>f.path===path);
  const chain=hierarchy.frames.filter(f=>path===f.path || path.startsWith(f.path+"."));
  const jump=(key:string)=>key.startsWith("#") ? pick(key.slice(1)) : visit(key);
  const numberTask=(id:string)=>plan.tasks.find(t=>t.id===id)!;
  return <section className="sys-level" aria-label="System structure">
    <nav className="sys-trail" aria-label="System path">
      <SurfaceButton onClick={()=>visit("")} aria-current={path?undefined:"page"}>Whole system</SurfaceButton>
      {chain.map(f=><span key={f.path}><ChevronRight /><SurfaceButton title={f.path} aria-current={f.path===path?"page":undefined}
        onClick={()=>visit(f.path)}>{f.name}</SurfaceButton></span>)}
      {focused && focused.path!==path && <SurfaceButton surface="systemCurrent" onClick={()=>visit(focused.path)}>Selected task</SurfaceButton>}
    </nav>
    <div className="sys-title">
      <div><h3>{scope.name}</h3>
        <small>{plural(scope.tasks,"task")} · {plural(scope.approvals,"approval")} · {plural(scope.effects,"external action")}</small></div>
      {scope.version && <CloudLink className="ref" href={"/systems?version="+scope.version}>{scope.adapted?"Adapted from":"Source"} {short(scope.version)}</CloudLink>}
    </div>
    {frame && <p className="sys-caption">{frame.path} / {frame.original}</p>}
    {!matrix && <Bands key={"size-"+path} {...{hierarchy,path,visit}} size={scope.tasks} />}
    {scope.observed && <div className="sys-caption">{scope.observed.done} complete · {scope.observed.skipped} skipped · {plural(scope.observed.attempts,"attempt")} · {cost(scope.observed.spentMicros)} spent
      {scope.observed.spanMs!==undefined && " · "+duration(scope.observed.spanMs)+" measured span"}
      {scope.observed.usage && " · "+(scope.observed.usage.inputTokens+scope.observed.usage.outputTokens).toLocaleString("en-US")+" reported tokens"}</div>}
    {!matrix && <div className="sys-list" role="group" aria-label="Components and local tasks">
      <div className="sys-entry sys-label"><span>Component or task</span><span>{project?"Progress":"Tasks"}</span>
        <span>{project?view.children.length?"Span":"Attempts":"Path"}</span><span>{project?"Spent":"One pass"}</span><span /></div>
      {view.children.map(c=><SurfaceButton surface="systemEntry" key={c.path} onClick={()=>visit(c.path)}
        data-selected={!!focused && (focused.path===c.path || focused.path.startsWith(c.path+"."))}>
        <span><strong>{c.name}</strong><small>{c.path} / {short(c.version!)}{c.adapted?" / adapted":""}</small></span>
        <span>{c.observed ? c.observed.done+" / "+c.tasks : c.tasks}</span>
        <span>{c.observed ? c.observed.spanMs!==undefined?duration(c.observed.spanMs):c.observed.state : duration(c.nominalPathMs)}</span>
        <span>{cost(c.observed?.spentMicros??c.onePassMicros)}</span><ChevronRight />
      </SurfaceButton>)}
      {view.local.map(t=><SurfaceButton key={t.id} surface="systemEntry" data-selected={selected===t.id} onClick={()=>pick(t.id)}>
        <span><strong>{t.title}</strong><small>{t.local} / {numberTask(t.id).role}</small></span>
        <span>{project?<State value={states?.[t.id]??t.state!} />:1}</span>
        <span>{project ? plural(project.work[t.id].attempt,"attempt") : duration(numberTask(t.id).durationMs)}</span>
        <span>{cost(project?.work[t.id].charged??numberTask(t.id).costMicros)}</span><ChevronRight />
      </SurfaceButton>)}
    </div>}
    <Dependencies key={"links-"+path} {...{view,jump,matrix}} />
    <p className="sys-tip">{project?"Each total includes all descendants. Spans run from the first recorded claim to the last completion. Skipped tasks carry no charge.":
      "Path uses nominal durations without queue delays. One pass counts all tasks once, including alternatives. The project policy applies across the whole system."}</p>
  </section>;
}
