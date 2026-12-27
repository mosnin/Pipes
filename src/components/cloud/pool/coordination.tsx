"use client";

import {useMemo,useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import type {Plan} from "@/domain/cloud/plan";
import type {Pool} from "@/domain/cloud/reservations/schema";
import type {Project} from "@/domain/cloud/runtime";
import {instanceOf,type Hierarchy} from "@/domain/cloud/hierarchy";
import {compare,groupsOf,outline} from "@/domain/cloud/coordinated/blocks";
import type {Study,Timing} from "@/domain/cloud/coordinated/game";
import {coordinate} from "@/domain/cloud/coordinated/draft";
import {historyOf} from "@/domain/cloud/coordinated/agent";
import {measure} from "@/domain/cloud/coordinated/play";
import {useAction,useCloud} from "../data";
import {Action,Modes,Notice} from "../ui";
import {download,fmt} from "./chart";
import {Rehearse,Blocked,LiveWaves} from "./timeline";

type Base={plan:Plan;open:(id:string)=>void};
type Optimize=Base&{version:string;input:Pool;names:string[];sample:boolean;edit:boolean;
  fixed:()=>void;independent?:string};
type Read=Base&{hierarchy?:Hierarchy;project?:Project;version?:string};
const title=(mode:Timing)=>mode==="current"?"Current requests":"Prior requests";
const explain=(mode:Timing)=>mode==="current"?
  "Intake reports first in each slot. Dispatchers can use those requests and earlier decisions.":
  "Dispatchers act before this slot’s requests. They can use past slots and earlier decisions.";
const orders=(x:Study)=>x.status==="incomplete"?"Unresolved":x.status==="short"?"No guarantee":fmt(String(x.root.kept))+" orders";

export function Coordination({plan,input,version,names,sample,open,edit,fixed,independent}:Optimize){
  const [mode,select]=useState<Timing>("current");
  const [notice,note]=useState("");
  const {go}=useCloud();
  const {submit,error,busy,clear}=useAction();
  const ready=input.cells.every(c=>c.first===c.last&&c.keep===1);
  const result=useMemo(()=>{
    if(!ready)return {};
    try{return {study:compare(plan,input)};}
    catch(e){return {error:e instanceof Error?e.message:"Review the sequences."};}
  },[input,plan,ready]);
  if(!ready)return <div className="pl-tools">
    <p>Coordination compares fixed starts. It counts joint orders and needs Keep set to 1 for every sequence.</p>
    <Action onClick={fixed}>Use earliest starts and Keep 1</Action>
  </div>;
  if(!result.study)return <Notice>{result.error}</Notice>;
  const r=result.study,g=r[mode],unit=r.input.unit;
  const save=async()=>{
    clear();note("");
    try{
      const {request}=await coordinate(version,plan,r.input,mode);
      const draft=await submit("coordinate",{request});
      if(draft)go("/systems?version="+draft.id+"&view=pool");
    }catch(e){note(e instanceof Error?e.message:"Review the schedule.");}
  };
  return <section aria-label="Coordination comparison">
    <div className="pl-facts">
      <div><small>All joint orders</small><strong>{fmt(r.total)}</strong></div>
      <div><small>Within limit</small><strong>{g.status==="incomplete"?"—":fmt(String(g.root.screened))}</strong></div>
      <div><small>Outside patterns</small><strong>{fmt(r.external)}</strong></div>
      <div><small>Independent</small><strong>{independent?fmt(independent):"—"}</strong></div>
    </div>
    <div className="pl-points wv-timing" role="group" aria-label="Information available">
      {([r.prior,r.current]).map(s=><SurfaceButton type="button" key={s.mode} surface="poolChoice"
        aria-pressed={mode===s.mode} aria-label={title(s.mode)} disabled={!!busy}
        onClick={()=>{clear();note("");select(s.mode);}}>
        <strong>{title(s.mode)}</strong>
        <small data-over={s.status==="short"}>{orders(s)}</small>
      </SurfaceButton>)}
    </div>
    <p className="pl-help wv-intro">{explain(mode)} Within limit counts complete histories, including any that need future information.</p>
    {g.status==="incomplete"?<Notice>The check stopped after {fmt(g.states)} states. Reduce the number of sequences. No policy is available.</Notice>:
      g.status==="short"?<div className="wv-short"><strong>No policy covers every outside request.</strong>
        <Blocked {...{g,names}}/></div>:
      <><Rehearse {...{g,names,unit,sample,open}}/>
        <div className="pl-tools pl-summary">
          <div><strong>{fmt(String(g.root.kept))} joint orders</strong>
            <small>{g.end} slots · {g.moves.at(-1)!.wave} waves · {fmt(g.states)} states checked</small></div>
          {edit&&<Action primary disabled={!!busy} onClick={save}>Draft coordinated system</Action>}
        </div>
        {(notice||error)&&<Notice>{notice||error}</Notice>}</>}
    {g.status==="fits"?<p className="pl-help">The draft saves the rules for every request. Each rehearsal is one possible history.
      All sequences finish before independent review.</p>:g.status==="short"&&
      <p className="pl-help">Use Edit demand to try a higher limit or move a sequence to a different slot.</p>}
  </section>;
}

export function Agreements({plan,project,version,hierarchy,open}:Read) {
  const {groups}=useMemo(()=>groupsOf(plan),[plan]);
  const [pick,choose]=useState("");
  const selected=groups.find(g=>g.anchor===pick)??groups[0];
  const {g,spec}=selected;
  const {unit,capacity}=spec.input;
  const name=(id:string)=>instanceOf(hierarchy,id)?.names.join(" / ")||id;
  const names=g.tracks.map(t=>name(t.id));
  const labels=groups.map(({anchor},i)=>[anchor,"Group "+(i+1)] as const);
  const lanes=project?historyOf(selected,project):undefined;
  function save(){
    download("coordination-"+selected.anchor,{
      format:"fabric1.coordination.v1",version:project?.version??version,
      agreement:spec,summary:outline(g),members:g.tracks.map(({id,tasks})=>({id,tasks})),waves:g.moves,
      ...(project&&lanes?{project:project.id,revision:project.rev,observed:measure(g,lanes),lanes:Object.fromEntries(lanes)}:{})
    });
  }
  return <section aria-label="Coordinated group" className="pl-work">
    {groups.length>1&&<div className="pl-tools"><Modes label="Coordinated groups" choices={labels}
      value={selected.anchor} onSelect={choose}/></div>}
    <div className="pl-tools">
      <div><strong>{title(spec.timing)}</strong><small>{names.length} sequences · {fmt(capacity)} {unit} per slot · {g.moves.at(-1)!.wave} waves</small></div>
      <div className="pl-buttons"><Action onClick={save}>{project?"Export reports":"Export agreement"}</Action></div>
    </div>
    {lanes?<LiveWaves key={selected.anchor} {...{g,names,unit,open,lanes}}/>:
      <><p className="pl-help">{explain(spec.timing)} {fmt(String(g.root.kept))} joint orders.</p>
        <Rehearse key={selected.anchor} {...{g,names,unit,open}}/></>}
    <p className="pl-help">Requests in the same wave can arrive together. Each wave waits for every earlier wave.
      Amounts are declared per turn. No equipment is connected.</p>
  </section>;
}
