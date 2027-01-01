"use client";

import { Select } from "@/components/ui/select";
import {useMemo,useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {Segmented} from "@/components/ui/segmented";
import {Action} from "../../cloud/ui";
import {CauseInspector,type Lab} from "./cause-view";
import {PairScan} from "./pairs";
import type {Controls,Group,Panel,Tab} from "./selection";
export {Endpoints} from "./endpoints";

const tabs:{label:string;value:Tab}[]=[
  {value:"paths",label:"Paths"},{value:"cuts",label:"Cuts"},{value:"folds",label:"Folds"},
  {value:"pairs",label:"Pairs"},{value:"wires",label:"Wires"}
];
const options:{id:Group;label:string}[]=[
  {id:"near",label:"Cut nearest start"},{id:"far",label:"Cut nearest destination"},
  {id:"always",label:"In every minimum cut"},{id:"sometimes",label:"In some minimum cuts"},
  {id:"never",label:"In no minimum cut"}
];

function Rows({r,visit,marked,panel,omit,point}:Controls){
  const [limit,more]=useState(16);
  const [active,open]=useState<number>();
  const {analysis:a,index,view}=r;
  const membership=useMemo(()=>{
    const all=new Set(a.always),part=new Set(a.sometimes);
    return (rank:number)=>r.omit.has(rank)?"Omitted":all.has(rank)?"Every minimum cut":
      part.has(rank)?"Some minimum cuts":"No minimum cut";
  },[a,r]);
  return <div className="rx-lines">
    {marked.slice(0,limit).map((rank,i)=>{
      const {wire,from,to}=r.byRank.get(rank)!;
      const folded=view.owner[from]===view.owner[to],cell=index.items[view.owner[from]];
      const omitted=r.omit.has(rank);
      const all=a.always.includes(rank),none=a.never.includes(rank);
      const visible=active===rank;
      return <div className="rx-wire" key={rank} onPointerEnter={e=>{if(e.pointerType!=="touch")point(rank);}}
        onPointerLeave={()=>point()} data-wire={rank}>
        <SurfaceButton aria-expanded={visible} surface="routeCase" onClick={()=>{open(visible?undefined:rank);point(visible?undefined:rank);}}
          onFocus={()=>point(rank)} onBlur={()=>point()}>
          <strong>{panel.tab==="paths"?(i+1)+". ":""}{index.items[from].name} → {index.items[to].name}</strong>
          <small>{rank} · {membership(rank)}{folded?" · folded":""}</small>
        </SurfaceButton>
        {visible&&<div className="rx-open">
          <p>{wire.source} → {wire.target}</p>
          <small>{wire.kind}{wire.implicit?" · inferred":""}{wire.initial?" · initial":""}
            {wire.shared?" · shared":""} · {wire.id}</small>
          {folded&&<small>Inside {cell.path}</small>}
          <div className="sx-actions">
            <Action onClick={()=>omit(omitted?[...r.omit].filter(n=>n!==rank):[...r.omit,rank])}>
              {omitted?"Restore wire":"Omit wire"}
            </Action>
            {!omitted&&!none&&<SurfaceButton surface="structureText" onClick={()=>visit({tab:"cuts",group:"including",rank})}>Cut with {rank}</SurfaceButton>}
            {!omitted&&!all&&<SurfaceButton surface="structureText" onClick={()=>visit({tab:"cuts",group:"omitting",rank})}>Cut without {rank}</SurfaceButton>}
            {!omitted&&none&&<SurfaceButton surface="structureText" onClick={()=>visit({tab:"pairs",rank})}>Find partners</SurfaceButton>}
          </div>
        </div>}
      </div>;
    })}
    {limit<marked.length&&<Action onClick={()=>more(limit+24)}>More wires</Action>}
    {!marked.length&&<p>No wires in this selection.</p>}
  </div>;
}

function Routes(props:Controls){
  const {r,visit,panel}=props;
  const [limit,more]=useState(16);
  const {routes}=r.analysis;
  if(panel.route!==undefined)return <>
    <SurfaceButton surface="routeBack" onClick={()=>visit({tab:"paths"})}>← All paths</SurfaceButton>
    <strong>Route {panel.route+1} · {props.marked.length} {props.marked.length===1?"wire":"wires"}</strong>
    <Rows key={panel.route} {...props}/>
  </>;
  if(!routes.length)return <>
    <strong>No directed route</strong>
    <p>No path links these parts in this boundary, direction and set of active wires. Try reversing the endpoints or widening the boundary.</p>
  </>;
  return <>
    <strong>Wire-disjoint paths</strong>
    <p>These paths share no wires. They may share a quantity, a controller or a failure cause.</p>
    <div className="rx-lines">
      {routes.slice(0,limit).map((path,i)=>{
        const start=r.byRank.get(path[0])!.wire.source,end=r.byRank.get(path.at(-1)!)!.wire.target;
        return <SurfaceButton surface="routeCase" key={i} data-route={i} onClick={()=>visit({tab:"paths",route:i})}>
          <span className="sx-row"><strong>Route {i+1}</strong><small>{path.length} {path.length===1?"wire":"wires"}</small></span>
          <small>{start} → {end}</small>
        </SurfaceButton>;
      })}
      {limit<routes.length&&<Action onClick={()=>more(limit+24)}>More routes</Action>}
    </div>
    <Action onClick={()=>visit({tab:"cuts",group:"near"})}>Check minimum cut</Action>
  </>;
}

function Folds({expand,...props}:Controls&{expand:()=>void}){
  const {r,visit}=props;
  const {index,gap,hops}=r;
  const [limit,more]=useState(20);
  const [points,show]=useState(6);
  const [inside,reveal]=useState(0);
  if(!hops.length)return <p>No route in the diagram or in the resolved system.</p>;
  return <>
    {gap?<div className="rx-gap">
      <strong>Break inside {index.items[gap.cell].name}</strong>
      <p>The incoming wires can reach {gap.reachable.length} {gap.reachable.length===1?"quantity":"quantities"} inside this fold.
        None feeds the next line.</p>
      <strong>Enters at</strong>
      {gap.entries.slice(0,points).map(n=><small key={n}>{index.items[n].path}</small>)}
      <strong>Needs</strong>
      {gap.needed.slice(0,points).map(n=><small key={n}>{index.items[n].path}</small>)}
      {Math.max(gap.entries.length,gap.needed.length)>points&&
        <Action onClick={()=>show(points+20)}>More inputs and exits</Action>}
      <SurfaceButton surface="routeReveal" aria-expanded={inside>0} onClick={()=>reveal(inside?0:12)}>
        {inside?"Hide reachable quantities":"Show reachable quantities"}
      </SurfaceButton>
      {inside>0&&<div className="rx-reachable" role="group" aria-label="Reachable quantities">
        {gap.reachable.slice(0,inside).map(n=><span key={n}>{index.items[n].path}</span>)}
        {gap.reachable.length>inside&&<Action onClick={()=>reveal(inside+24)}>More quantities</Action>}
      </div>}
      <p>{r.count?"A different path works. See Paths for its exact steps.":"No alternative route works inside this boundary."}</p>
      <Action onClick={expand}>Expand all levels</Action>
    </div>:<p>At least one resolved path follows this shortest diagram route through every fold.</p>}
    <strong>Diagram route · {hops.length} {hops.length===1?"line":"lines"}</strong>
    <div className="rx-lines">
      {hops.slice(0,limit).map(({from,to,ranks},i)=>
        <SurfaceButton key={i} surface="routeCase" data-blocked={i===gap?.hop}
          onClick={()=>visit({tab:"wires",bundle:r.view.groups.findIndex(g=>g.from===from&&g.to===to)})}>
          <strong>{i+1}. {index.items[from].name} → {index.items[to].name}</strong>
          <small>{ranks.length} active {ranks.length===1?"wire":"wires"}{i===gap?.hop?" · blocked":""}</small>
        </SurfaceButton>)}
      {limit<hops.length&&<Action onClick={()=>more(limit+30)}>More lines</Action>}
    </div>
  </>;
}

function Cuts(props:Controls){
  const {r,panel,visit,marked,omit}=props;
  const key=panel.group??"near";
  const witness=key==="near"||key==="far"||key==="including"||key==="omitting";
  const selected=key==="including"||key==="omitting";
  return <>
    <Select size="sm" aria-label="Cut or membership" value={key}
      onValueChange={choice=>visit({tab:"cuts",group:choice as Group})}
      options={[
        ...(selected?[{value:key,label:`Cut ${key==="including"?"with":"without"} wire ${panel.rank}`}]:[]),
        ...options.map(k=>({value:k.id,label:k.label}))
      ]} />
    <strong>{marked.length} {marked.length===1?"wire":"wires"}</strong>
    <p>{witness?r.count?"Removing this set blocks every resolved path. A wire on each packed path must be removed, so a smaller set cannot work.":
      "No removals are needed. The endpoints are already separated.":
      key==="always"?"Every smallest separating set needs each of these wires.":
      key==="sometimes"?"Each wire belongs to at least one minimum cut. Expand it to see cuts with and without it.":
      "Any single one can be omitted without reducing the route count. Several together can still matter."}</p>
    {witness&&marked.length>0&&<Action onClick={()=>omit([...r.omit,...marked])}>Rehearse cut</Action>}
    <Rows key={key+"-"+panel.rank} {...props}/>
  </>;
}

function Wires(props:Controls){
  const {panel,visit,marked,r}=props;
  const bundle=panel.bundle===undefined?undefined:r.view.groups[panel.bundle];
  return <>
    {bundle&&<strong>{r.index.items[bundle.from].path} → {r.index.items[bundle.to].path}</strong>}
    <div className="sx-actions">
      <Action onClick={()=>visit({tab:"wires",group:"all"})}>All {r.lines.length}</Action>
      <Action onClick={()=>visit({tab:"wires",group:"omitted"})}>Omitted {r.omit.size}</Action>
    </div>
    <strong>{marked.length} {marked.length===1?"wire":"wires"}</strong>
    <Rows key={panel.group??panel.bundle} {...props}/>
  </>;
}

const start=(tab:Tab):Panel=>tab==="cuts"?{tab,group:"near"}:tab==="wires"?{tab,group:"all"}:{tab};
export function Review({back,expand,lab,...props}:Controls&{back:()=>void;expand:()=>void;lab?:Lab}){
  const {r,visit,panel,omit}=props;
  const {tab}=panel;
  return <aside className="sx-aside rx-aside" tabIndex={-1} aria-label="Route inspector">
    <div className="sx-row rx-title">
      <strong>{lab?"Shared causes":"Route separation"}</strong>
      <SurfaceButton surface="routeEnter" onClick={()=>visit(start(lab?"paths":"causes"))}>{lab?"← Routes":"Shared causes →"}</SurfaceButton>
      <SurfaceButton surface="structureLink" onClick={back}>Diagram ↑</SurfaceButton>
    </div>
    <div className="sx-stats">
      <SurfaceButton data-metric="paths" onClick={()=>visit(start("paths"))}><small>Paths</small><strong>{r.count}</strong></SurfaceButton>
      <SurfaceButton data-metric="minimum" onClick={()=>visit(start("cuts"))}><small>Min cut</small><strong>{r.analysis.near.crossing.length}</strong></SurfaceButton>
      <SurfaceButton data-metric="always" onClick={()=>visit({tab:"cuts",group:"always"})}><small>Every min cut</small><strong>{r.analysis.always.length}</strong></SurfaceButton>
    </div>
    {r.omit.size>0&&<div className="rx-omitted sx-row">
      <span>{r.omit.size} omitted · {r.baseline} → {r.count} {r.count===1?"path":"paths"}</span>
      <SurfaceButton surface="structureText" onClick={()=>omit([])}>Restore all</SurfaceButton>
    </div>}
    {!lab&&<Segmented<Tab> size="sm" value={tab} label="Route evidence" options={tabs} onValueChange={key=>visit(start(key))}/>}
    <div className="rx-review">
      {r.gap&&tab!=="folds"&&<SurfaceButton surface="routeWarning" onClick={()=>visit(start("folds"))}>Check a break in the diagram →</SurfaceButton>}
      {lab?<CauseInspector key={lab.c.r.index.direction+":"+lab.c.summary.mode} {...lab}/>:tab==="paths"?<Routes {...props}/>:tab==="cuts"?<Cuts {...props}/>:tab==="pairs"?<PairScan {...props}/>:
        tab==="folds"?<Folds {...props} expand={expand}/>:<Wires {...props}/>}
    </div>
    <small className="rx-scope">{r.view.root.path||"Full assembly"} · {r.edges.length} active {r.edges.length===1?"wire":"wires"}. Structural model only.</small>
  </aside>;
}
