"use client";

import {useEffect,useMemo,useRef,useState} from "react";
import useSWR from "swr";
import type {Overview} from "@/domain/cloud/overview";
import type {WorkGraph} from "@/domain/cloud/topology";
import {scope,trace,type Direction,type Trace} from "@/domain/cloud/lineage/trace";
import {reference} from "@/domain/cloud/lineage/reference";
import {useCloud} from "../data";
import {Action,CloudTitle,Jump,Loading,Modes,Notice,Quiet} from "../ui";
import {Select} from "@/components/ui/select";
import {description,selectedPath} from "./layout";
import {Diagram} from "./diagram";
import {Records} from "./records";
import {Inspector} from "./inspector";
import "./trace.css";

type Props={graph:WorkGraph;data:Overview};
export function WorkTrace({graph,data}:Props){
  const {guest,params,exampleTrace}=useCloud();
  const wants=guest&&exampleTrace&&params.get("example")==="dispatch";
  const sample=useSWR(wants?"guest:trace-dispatch":null,async()=>exampleTrace!(),
    {revalidateOnFocus:false,shouldRetryOnError:false});
  if(wants&&!sample.data)return <Loading error={sample.error} retry={sample.mutate}/>;
  const focus=(wants&&sample.data?sample.data.focus:params.get("focus"))||graph.nodes[0]?.key;
  const target=(wants&&sample.data?sample.data.target:params.get("target"))??"";
  const direction=params.get("direction")==="origins"?"origins":"impact";
  if(!graph.nodes.some(n=>n.key===focus))return <>
    <CloudTitle title="Dependency trace"><Jump href="/map">Graph of work</Jump></CloudTitle>
    <Quiet>{focus?"The starting record is outside the current workspace window.":"Create a system to trace its dependencies."}</Quiet>
  </>;
  return <Explore key={focus+direction} data={data} graph={graph} focus={focus} initial={direction} target={target}/>;
}

function Explore({graph,data,focus,initial,target}:Props&{focus:string;initial:Direction;target:string}){
  const {guest}=useCloud();
  const [source,start]=useState(focus);
  const [direction,orient]=useState<Direction>(initial);
  const [omit,hide]=useState<string[]>([]);
  const [chosen,pick]=useState(target);
  const [original,previous]=useState(false);
  const [rank,move]=useState(1n);
  const [diagram,expand]=useState(true);
  const detail=useRef<HTMLDivElement>(null);
  const result=useMemo(()=>{
    try{return {t:trace(graph,source,direction,omit)};}
    catch(e){return {problem:e instanceof Error?e.message:"The workspace changed. Restart this trace."};}
  },[graph,source,direction,omit]);
  const t=result.t;
  const end=t?.frame.index.get(chosen);
  const missing=!!chosen&&(end===undefined||!t||t.before.distance[end]<0);
  const at=t&&end!==undefined&&!missing?end:t?.rows[0]?.id??t?.frame.root??0;
  const selected=useMemo(()=>t?selectedPath(t,at,original,rank):null,[t,at,original,rank]);
  const options=useMemo(()=>graph.nodes.map(n=>({value:n.key,label:n.title+" · "+description(n)})),[graph]);
  const clear=()=>{move(1n);previous(false);};
  const reset=()=>{hide([]);pick("");clear();};
  const focusAt=(id:number)=>{
    pick(t!.frame.nodes[id].key);
    clear();
  };
  const inspect=(id:number)=>{
    focusAt(id);
    const el=detail.current;
    if(el&&el.parentElement!.clientWidth<=800)el.scrollIntoView({block:"start"});
  };
  const toggle=(id:number)=>{
    const key=t!.frame.nodes[id].key;
    hide(omit.includes(key)?omit.filter(o=>key!==o):[...omit,key]);
    clear();
  };
  return <div className="wt">
    <CloudTitle title="Dependency trace" subline={direction==="impact"?
      "Follow work that depends on the starting record.":"Follow the records behind this work."}>
      <Jump href={"/map?focus="+encodeURIComponent(source)}>Graph of work</Jump>
      {guest&&<Jump href="/map?view=trace&example=dispatch">Delivery example</Jump>}
    </CloudTitle>
    <div className="wt-controls">
      <div className="wt-start">
        <small>Start</small>
        <Select size="sm" aria-label="Starting record" options={options} value={source} onValueChange={key=>{start(key);reset();}}/>
      </div>
      <Modes label="Trace direction" value={direction} choices={[["impact","Impact"],["origins","Origins"]]}
        onSelect={d=>{if(d!==direction){orient(d);reset();}}}/>
      <div className="cloud-actions">
        <Action aria-expanded={diagram} onClick={()=>expand(!diagram)}>{diagram?"Hide diagram":"Show diagram"}</Action>
        <Action disabled={!omit.length&&!result.problem} onClick={()=>{hide([]);clear();}}>Reset test</Action>
      </div>
    </div>
    {result.problem&&<Notice>{result.problem}</Notice>}
    {t&&selected&&<>
      <div className="wt-summary" role="status">
        <span><b>{t.summary.remaining}</b> of {t.summary.linked} connected</span>
        <span><b>{t.summary.hidden}</b> hidden</span>
        <span data-loss={!!t.summary.lost}><b>{t.summary.lost}</b> disconnected</span>
        <span><b>{t.summary.longer}</b> longer</span>
        <span><b>{t.summary.fewer}</b> fewer paths</span>
        <small>Recent work · {t.summary.records} records</small>
      </div>
      {omit.length>0&&<div className="wt-omit"><small>Hidden for this test</small>
        {omit.map(key=><Action key={key} onClick={()=>toggle(t.frame.index.get(key)!)}>
          Restore {t.frame.nodes[t.frame.index.get(key)!].title}
        </Action>)}
      </div>}
      {missing&&<Notice>The selected record left the current window. Showing the first available record.</Notice>}
      {diagram&&<Diagram t={t} selected={selected} target={at} pick={inspect}/>}
      <div className="wt-bottom">
        <Records t={t} target={at} key={source+direction} pick={inspect} toggle={toggle}/>
        <div ref={detail} className="wt-detail">
          <Inspector t={t} target={at} selected={selected} pick={focusAt} move={move} toggle={toggle}
            key={source+direction+at+String(selected.before)} previous={show=>{previous(show);move(1n);}}/>
          <Handoff t={t} data={data} target={at} rank={selected.chosen} original={selected.before}/>
        </div>
      </div>
    </>}
  </div>;
}

function Handoff({t,data,target,rank,original}:{t:Trace;data:Overview;target:number;rank:bigint;original:boolean}){
  const {guest}=useCloud();
  const [open,show]=useState(false);
  const {nodes,root,direction}=t.frame;
  const [copied,copy]=useState("");
  const window=scope(data);
  // Recompute when the authorized graph actually changes. Keep numbered
  // arguments hidden until the digest belongs to this particular snapshot.
  const [result,set]=useState<{source:Trace;data:Overview;pin?:string;error?:boolean}>();
  useEffect(()=>{
    if(!open)return;
    let current=true;
    reference(t,data.workspace.id,scope(data)).then(
      pin=>{if(current)set({source:t,data,pin});},
      ()=>{if(current)set({source:t,data,error:true});}
    );
    return ()=>{current=false;};
  },[open,t,data]);
  const {pin,error}=result?.source===t&&result.data===data?result:{};
  const text=JSON.stringify({name:"get_work_graph",arguments:{focus:nodes[root].key,trace:{
    direction,expected:pin,omit:t.exclude.map(i=>i+1),
    ...(target!==root?{show:"path",target:target+1,rank:String(rank),original}:{})
  }}},null,2);
  const write=async()=>{
    try{await navigator.clipboard.writeText(text);copy(text);}
    catch{copy("manual");}
  };
  return <details className="wt-hand" onToggle={e=>show(e.currentTarget.open)}>
    <summary>Scope and agent request</summary>
    <p>Up to {window.recent} recent records per source list. Earlier, archived or inaccessible records can change the answer.</p>
    {!!window.atLimit.length&&<p>At the window limit · {window.atLimit.join(", ")}</p>}
    {window.partialHistory&&<p>Some experiments or assembly versions are outside this window.</p>}
    <p>A path records a reference. Hiding a record only changes this view. Confirm operational impact separately.</p>
    {guest&&<p>This sample request uses IDs from this tab. Start with a fresh summary on a connected workspace.</p>}
    {open&&(error?<Notice>Cannot pin the current graph.</Notice>:pin?<>
      <pre tabIndex={0}>{text}</pre>
      <Action onClick={write}>{copied===text?"Copied":"Copy request"}</Action>
      {copied==="manual"&&<p>Select the request above and copy it.</p>}
    </>:<p>Checking references…</p>)}
  </details>;
}
