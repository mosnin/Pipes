"use client";

import {useMemo,useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Segmented} from "@/components/ui/segmented";
import {unitOf} from "@/domain/studio/evaluate";
import {ancestry,crossings,findItems,tipCount,type Item,type Edge,type Partition} from "@/domain/studio/structure/tree";
import {reading,terms,useStudio} from "../context";
import {Action} from "../../cloud/ui";
import type {Filter,Look} from "./diagram";

export type Tab="parts"|"connections"|"reuse";
type Props={view:Partition;bundle?:number;back:()=>void;tab:Tab;filter:Filter;look:Look;point:(look:Look)=>void;
  visit:(tab:Tab,filter?:Filter)=>void;choose:(n:Item)=>void;open:(n:Item)=>void;query:string;search:(text:string)=>void};
const tabs=[
  {value:"parts" as const,label:"Parts"},{value:"connections" as const,label:"Links"},
  {value:"reuse" as const,label:"Reuse"}
];

export function AtTime({view}:{view:Partition}){
  const {a,report,time,step,seek}=useStudio();
  const {focus:n}=view;
  const values=report?.run.series[n.path];
  if(!values||!report)return null;
  const {times}=report.run,unit=unitOf(a,n.path);
  return <section className="sx-time">
    <div className="sx-row"><span>{reading(time,a.book.time.unit)}</span>
      <strong data-reading={values[step]}>{reading(values[step],unit)}</strong></div>
    <Input density="compact" aria-label="Simulation sample" aria-valuetext={reading(time,a.book.time.unit)} type="range"
      min={0} max={times.length-1} value={step} onChange={e=>seek(e.currentTarget.valueAsNumber)}/>
    <small>Simulated · {times.length.toLocaleString("en-US")} samples</small>
  </section>;
}

function PartList({view,choose,query,point,tab}:Props){
  const {focus,index,root}=view;
  const [limit,set]=useState(18);
  const others=tab==="reuse";
  const list=others?index.families.get(focus.key)!:findItems(index,query.trim()?root:focus,query);
  return <>
    <div className="sx-row sx-list-title">
      <strong>{others?"Same definition":query.trim()?"Search results":"Direct parts"}</strong><small>{list.length}</small>
    </div>
    {others&&<p>These addresses use the same definition. Settings and simulation readings may differ.</p>}
    {!list.length&&<p>{query.trim()?"No matching parts inside this boundary.":focus.kind==="system"?
      "No parts installed here.":"This is an individual part. Select a parent above, or check its links."}</p>}
    {list.slice(0,limit).map(n=>
      <SurfaceButton key={n.id} surface="structurePart" onClick={()=>choose(n)}
        aria-label={"Select "+(n.path||"root")} data-address={n.path} aria-pressed={focus===n}
        onPointerEnter={e=>{if(e.pointerType!=="touch")point({item:n});}} onPointerLeave={()=>point({})}
        onFocus={()=>point({item:n})} onBlur={()=>point({})}>
        <span><b>{n.name}</b><small>{others||query.trim()?n.path||"Root":terms[n.kind]}</small></span>
        <span>{n.kind==="system"?tipCount(n)+(tipCount(n)===1?" leaf":" leaves"):n.incoming+n.outgoing+(n.incoming+n.outgoing===1?" link":" links")}</span>
      </SurfaceButton>)}
    {list.length>limit&&<Action onClick={()=>set(limit+36)}>More parts</Action>}
  </>;
}

function LinkItem({edge:e,view:v,choose,point,expanded,toggle}:Props&{edge:Edge;expanded:boolean;toggle:()=>void}){
  const {wire:w}=e;
  const s=v.index.items[e.from],t=v.index.items[e.to];
  const inside=v.owner[s.id]!==-1&&v.owner[t.id]!==-1;
  const hidden=inside&&v.owner[s.id]===v.owner[t.id];
  return <div className="sx-link" onPointerEnter={ev=>{if(ev.pointerType!=="touch")point({edge:e.rank});}}
    onPointerLeave={()=>point({})} data-wire={e.rank}>
    <SurfaceButton onClick={toggle} aria-expanded={expanded} onFocus={()=>point({edge:e.rank})} onBlur={()=>point({})}>
      <strong>{s.name} → {t.name}</strong>
      <small>{w.kind}{w.initial?" · initial":w.shared?" · shared":w.implicit?" · inferred":""}
        {hidden?" · folded":!inside?" · crosses view":""}</small>
    </SurfaceButton>
    {expanded&&<div className="sx-addresses">
      {w.label&&<p>{w.label}</p>}
      <span>{w.id}{w.polarity?" · "+w.polarity:""}{w.delay?" · delay "+reading(w.delay.time,v.index.a.book.time.unit):""}</span>
      <SurfaceButton onClick={()=>choose(s)}>From · {s.path}</SurfaceButton>
      <SurfaceButton onClick={()=>choose(t)}>To · {t.path}</SurfaceButton>
      {w.local&&<small>Local ports · {w.local.source} → {w.local.target}</small>}
    </div>}
  </div>;
}

function WireList(props:Props){
  const {view,filter,point}=props;
  const {focus,index}=view;
  const sets=useMemo(()=>crossings(index,focus),[index,focus]);
  const [limit,set]=useState(16);
  const [active,toggle]=useState<number>();
  const group=props.bundle===undefined?undefined:view.groups[props.bundle];
  const edges=group?group.edges:filter==="all"?[...sets.incoming,...sets.outgoing,...sets.inside]:sets[filter];
  return <>
    <div className="sx-list-title sx-row">
      <strong>{group?"Wires in this line":filter==="incoming"?"Entering":filter==="outgoing"?"Leaving":filter==="inside"?"Internal":"All connections"}</strong>
      <small>{edges.length}</small>
    </div>
    {group&&<div className="sx-line">
      <strong>{index.items[group.from].path} → {index.items[group.to].path}</strong>
      <SurfaceButton surface="structureText" onClick={()=>props.visit("connections")}>All links for {focus.name}</SurfaceButton>
    </div>}
    {view.index.direction==="influence"&&<p>Withdrawals point toward the affected stock. Environmental material endpoints are excluded. An influence may have zero response.</p>}
    {!edges.length&&<p>No connections in this direction at the selected boundary.</p>}
    {edges.slice(0,limit).map(e=><LinkItem key={e.rank} {...props} edge={e} expanded={active===e.rank}
      toggle={()=>{const selected=active!==e.rank;toggle(selected?e.rank:undefined);point(selected?{edge:e.rank}:{});}}/>)}
    {edges.length>limit&&<Action onClick={()=>set(limit+30)}>More links</Action>}
  </>;
}

export function Inspect(props:Props){
  const {view,choose,open,visit,tab,filter,query,search}=props;
  const {index,root,focus:n}=view;
  const {select,edit}=useStudio();
  const shared=index.a.sharing?.members.get(n.path);
  return <aside className="sx-aside" tabIndex={-1} aria-label="Structure inspector">
    <div className="sx-find">
      <Input density="compact" aria-label="Find an occurrence" value={query} placeholder="Find part, path or definition"
        onChange={e=>search(e.target.value)} onKeyDown={e=>{if(e.key==="Escape")search("");}}/>
      <SurfaceButton surface="structureLink" onClick={props.back}>Diagram ↑</SurfaceButton>
      {query&&<SurfaceButton surface="structureText" onClick={()=>search("")}>Clear</SurfaceButton>}
    </div>
    {!query.trim()&&<>
      <nav className="sx-parents" aria-label="Selected occurrence">
        {ancestry(index,root,n).map(p=><SurfaceButton key={p.id} onClick={()=>choose(p)}
          aria-current={p===n?"location":undefined}>{p.name}</SurfaceButton>)}
      </nav>
      <div className="sx-name">
        <h2>{n.name}</h2>
        <span>{n.path||"Root"} · {terms[n.kind]}</span>
        <small>Definition · {n.definition}</small>
        {shared&&<SurfaceButton surface="structureText" onClick={()=>choose(index.paths.get(shared.owner)!)}>Shared from {shared.owner}</SurfaceButton>}
      </div>
      <AtTime view={view}/>
      <div className="sx-stats">
        {([["incoming","In"],["outgoing","Out"],["inside","Inside"]] as const).map(([k,title])=>
          <SurfaceButton key={k} data-stat={k} aria-pressed={tab==="connections"&&filter===k}
            onClick={()=>visit("connections",filter===k?"all":k)}>
            <small>{title}</small><strong>{n[k]}</strong>
          </SurfaceButton>)}
      </div>
      <div className="sx-actions">
        {n.kind==="system"&&n!==root&&<Action onClick={()=>open(n)}>Open system</Action>}
        {n!==root&&<Action onClick={()=>select(n.path)}>On map</Action>}
        <SurfaceButton surface="structureText" onClick={()=>edit(n.path)}>Edit</SurfaceButton>
      </div>
      <Segmented<Tab> size="sm" value={tab} label="Occurrence details" options={tabs} onValueChange={key=>visit(key)}/>
    </>}
    {tab==="connections"?<WireList key={n.id+"-"+filter+"-"+index.direction+"-"+props.bundle} {...props}/>:
      <PartList key={n.id+"-"+query+"-"+tab} {...props}/>}
  </aside>;
}
