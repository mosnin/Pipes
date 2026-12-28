"use client";
import {SurfaceButton} from "@/components/ui/button";
import {useRef,useState} from "react";
import {useCloud} from "@/components/cloud/data";
import {Action,canEdit} from "@/components/cloud/ui";
import {useShell} from "@/components/shell/preferences";
import {canonicalJson} from "@/domain/runs/version";
import type {Family} from "@/domain/studio/format";
import type {Study} from "@/domain/studio/study";
import {CheckTabs} from "../checks";
import {Head,saveFile,toggleList} from "../controls";
import {useStudio} from "../context";
import {count,defaults,fromStudy,isNetwork,prior,type Setup} from "./config";
import {Hierarchy} from "./hierarchy";
import {Limits} from "./limits";
import {Tradeoffs} from "./tradeoffs";
import {Rules} from "./rules";
import {Cases,Inspector} from "./review";
import {useSizing} from "./use-sizing";
import "./sizing.css";

const panels=["Allocation","Limits","Cost trade-offs","Verification"] as const;
type Panel=typeof panels[number];
function matches(data:Study|undefined,setup:Setup){
  const spec=fromStudy(data);
  if(!spec)return false;
  if(!spec.cases.validation.length)spec.cases.validation=setup.cases.validation;
  return canonicalJson(spec)===canonicalJson(setup);
}

export function Sizing(){
  const {a,change}=useStudio();
  const family=a.book.family;
  if(!family?.slots.length)return <div className="st-scroll sz">
    <CheckTabs/>
    <Head title="System sizing" detail="Add compatible alternatives before allocating resources across nested systems.">
      <Action primary onClick={()=>change("Architecture")}>Set up alternatives</Action>
    </Head>
  </div>;
  return <Configured family={family}/>;
}
function Configured({family}:{family:Family}){
  const {a,study}=useStudio();
  const [setup,set]=useState<Setup>(()=>fromStudy(study)??defaults(a,family));
  const [editor,edit]=useState(false);
  const [requested,pin]=useState(study?.spec.sizing?.rank);
  function apply(next:Setup){
    set(next);pin(undefined);edit(false);
  }
  if(editor)return <div className="st-scroll sz">
    <CheckTabs/>
    <Rules setup={setup} close={()=>edit(false)} reset={()=>apply(defaults(a,family))} apply={apply}/>
  </div>;
  return <Board key={canonicalJson(setup)} setup={setup} requested={requested} edit={()=>edit(true)} apply={apply}/>;
}

function Board({setup,requested,edit,apply}:{
  setup:Setup;requested?:string;edit:()=>void;apply:(v:Setup)=>void
}){
  const {a,study,change,saved,dirty}=useStudio();
  const {guest}=useCloud();
  const {role}=useShell();
  const {report,issue,run,busy}=useSizing(setup,requested);
  const [panel,show]=useState<Panel>(requested?"Verification":"Allocation");
  const [path,focus]=useState("");
  const scroll=useRef<HTMLDivElement>(null);
  const label="System sizing";
  function open(next:Panel){show(next);if(scroll.current)scroll.current.scrollTop=0;}
  function limits(next:string){focus(next);open("Limits");}
  if(!report)return <div className="st-scroll sz" data-calculating={!!busy}>
    <CheckTabs/>
    <Head title={label} detail={issue||"Counting exact combinations from the subsystem boundaries…"}>
      <Action onClick={edit}>Rules</Action>
      <Action onClick={()=>change("Sweep")}>Sweep</Action>
    </Head>
  </div>;
  const {summary,assignment:current}=report;
  const {policy}=setup;
  const isPrior=isNetwork(a)&&BigInt(summary.domain)>BigInt(prior);
  const at=current.rank,blocked=!!busy;
  const record=matches(study,setup)?study:undefined;
  const active=record?.spec.sizing?.rank===at;
  const canSelect=at!=="0"&&summary.frontier.some(f=>f.rank===at);
  const choose=(id:string)=>{if(at!==id)void run("inspect",id);};
  const value=()=>saveFile("sizing-"+current.rank+".json",JSON.stringify({
    format:summary.engine,version:dirty?undefined:saved,model:a.book,setup,summary,current
  },null,2));
  return <div className="st-scroll sz" ref={scroll} data-calculating={!!busy}>
    <CheckTabs/>
    <Head title={label} detail={busy==="verify"?"Replaying both configurations…":
        "Exact counts for the declared rules. Check behavior in Verification."}>
      <Action disabled={blocked} onClick={edit}>Rules</Action>
      <Action disabled={blocked} onClick={value}>Export</Action>
      <Action disabled={blocked||!canSelect} primary onClick={()=>open("Verification")}>{active?"Review test":"Compare"}</Action>
    </Head>
    {issue&&<div className="st-notice" data-error="true" role="alert">{issue}</div>}
    <div className="sz-facts">
      {([["Configurations",summary.domain],["Feasible",summary.feasible],["Minimum cost",summary.best?.cost],
        ["Trade-offs",summary.frontier.length]] as const).map(([key,val])=>
        <div key={key}><small>{key}</small><strong data-stat={key}>{val===undefined?"—":count(val)}</strong></div>)}
    </div>
    <div className="sz-options">
      {toggleList(panels,panel,show,"Sizing views")}
      <div className="sz-inline" role="group" aria-label="Compare configurations">
        {([["Installed","0"],...(isPrior?[["Sweep choice",prior]]:[]),
          ...(summary.best&&summary.best.rank!=="0"?[["Lowest cost",summary.best.rank]]:[])] as string[][]).map(([title,id])=>
          <SurfaceButton type="button" key={title} disabled={blocked} aria-pressed={at===id}
            onClick={()=>choose(id)}>{title}</SurfaceButton>)}
      </div>
    </div>
    <div className="sz-columns">
      <section>
        {panel==="Allocation"&&<Hierarchy current={current} summary={summary} policy={policy} inspect={limits}/>}
        {panel==="Limits"&&<Limits key={path} summary={summary} setup={setup} path={path} apply={apply}/>}
        {panel==="Cost trade-offs"&&<Tradeoffs summary={summary} rank={at} policy={policy} choose={choose} disabled={blocked}/>}
        {panel==="Verification"&&<Cases current={current} setup={setup} study={record} busy={blocked} canSelect={canSelect}
          allowed={guest||canEdit(role)} pinned={guest||!!saved&&!dirty} verify={screen=>void run("verify",at,screen)}/>}
      </section>
      <Inspector summary={summary} current={current} setup={setup} inspect={limits} choose={choose} busy={blocked}/>
    </div>
  </div>;
}
