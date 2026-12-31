import {useMemo,useState} from "react";
import {Action} from "@/components/cloud/ui";
import {assemble} from "@/domain/studio/assemble";
import type {Book} from "@/domain/studio/format";
import {prettyUnit} from "@/domain/studio/evaluate";
import {resolve} from "@/domain/studio/modes/compile";
import type {Diagnosis as Trace} from "@/domain/studio/scale/diagnose";
import type {Report} from "@/domain/studio/scale/receipt";
import type {Panel} from "@/domain/studio/scale/panel";
import type {Run} from "./inputs";
import {saveFile,toggleList} from "../controls";
import {message} from "../context";
import {regional} from "./conditions";
import {amount} from "./profiles";
import {fixed,LoadMap,Readings} from "./load-map";
import {east,Setup,targetName} from "./sensors";

type Play=(id:string)=>void;
type Match=Extract<Panel,{status:"overlap"}>;
const tabs=["Panel","Readings","Load map"] as const;

function Certificate({s}:{s:Report}){
  const [state,set]=useState("");
  async function download(){
    set("Preparing source");
    try{
      const {measurementProof}=await import("@/domain/studio/scale/measurement-proof");
      saveFile("MeasurementPanel.lean",measurementProof(s),"text/plain");
      set("");
    }catch(e){set(message(e));}
  }
  const p=s.trace?.panel;
  if(!p||!(p.status==="optimal"||p.status==="overlap"))return null;
  return p.circuit?<div className="rg-focus">
    <div className="pg-line">
      <b>Independent check</b>
      <Action disabled={state==="Preparing source"} onClick={download}>Panel proof</Action>
    </div>
    <small>Lean 4 checks all {amount(s.root.fit.count)} passing starts and {p.status==="optimal"?
      "the minimum cost":"that no panel can separate them all from the target"}. It assumes the simulated cases and interval comparisons.</small>
    {state&&<small role="status">{state}</small>}
  </div>:<small>This measurement study is too large for the optional Lean check.</small>;
}

function PathName({path}:{path:string}){
  return <>{path.split(".").map((v,i)=><span key={i}>{i>0&&<>.<wbr/></>}{v}</span>)}</>;
}

function Common({p}:{p:Match}){
  if(!p.common.length)return <small>No readings left to distinguish these starts.</small>;
  const sorted=[...p.common].sort((a,b)=>Number(b.proposed)-Number(a.proposed));
  return <>
    <small>One possible set of readings for both starts. The target and pass columns show the values before measurement error.</small>
    <div className="sc-matrix rgm-common" role="region" tabIndex={0} aria-label="Common readings">
      <table>
        <thead><tr><th scope="col">Input</th><th scope="col">Target</th><th scope="col">Pass</th>
          <th scope="col">Error</th><th scope="col">Shared</th></tr></thead>
        <tbody>{sorted.map((v,i)=><tr key={i} data-trial={v.proposed}>
          <th scope="row"><PathName path={v.path}/><small>{v.proposed?"Trial":"Installed"} · {prettyUnit(v.unit)}</small></th>
          <td>{v.target}</td><td>{v.fit}</td><td>±{v.tolerance}</td><td data-match="yes">{v.reading}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </>;
}

function Minimum({p,play}:{p:Extract<Panel,{status:"optimal"}>;play:Play}){
  return <>
    <div className="rg-focus">
      <div className="pg-line"><b>Minimum cost · {amount(p.cost)}</b><span>{p.selected.length} of {p.channels} selected</span></div>
      <small>These readings separate the target from every passing start, even at the stated error limits. The search used {p.evidence.length} passing {p.evidence.length===1?"example":"examples"} and checked the final choice against all passes.</small>
    </div>
    <small>Each row shows the target range. Remove that measurement and the linked pass can look identical on all remaining selections.</small>
    <div className="rgm-selected">
      {p.selected.map((v,i)=><div key={i} className="pg-line rgm-row" data-trial={v.proposed}>
        <div><b><PathName path={v.path}/></b>
          <small>{v.proposed?"Trial":"Installed"} · {v.low} to {v.high} {prettyUnit(v.unit)} · ±{v.tolerance} · cost {amount(v.cost)}</small>
        </div>
        <Action onClick={()=>play(v.without)} aria-label={"Replay pass without "+v.path+(v.proposed?" trial":"")}>Replay without</Action>
      </div>)}
    </div>
  </>;
}

function Plan({t,play,attempt}:{t:Trace;play:Play;attempt?:(n:number)=>void}){
  const p=t.panel;
  if(!p)return <small>No panel requested. Use the reading ranks and load map to compare cases.</small>;
  if(p.status==="no_target")return <div className="rg-focus">
    <b>No matching target</b><small>Try another outcome or open the conditions and readings to widen the study.</small>
  </div>;
  if(p.status==="no_pass")return <div className="rg-focus">
    <b>No passing start to compare</b><small>Check the selected readings, constraints and available capacity.</small>
  </div>;
  return <>
    <div className="pg-line rgm-row">
      <div><b>Target #{p.id}</b><small>One start against every passing start</small></div>
      <Action onClick={()=>play(p.id)}>Replay target</Action>
    </div>
    {p.status==="optimal"?<Minimum p={p} play={play}/>:p.status==="overlap"?<>
      <div className="rg-focus">
        <b data-grade="over">Indistinguishable starts</b>
        <small>Passing start #{p.fit} can match the target on {p.channels?p.channels===1?"the one available measurement":"all "+p.channels+" available measurements":"the existing readings"}. No subset can separate them.</small>
        <div className="st-actions"><Action onClick={()=>play(p.fit)}>Replay pass</Action></div>
      </div>
    </>:<div className="rg-focus">
      <b>Search limit reached</b>
      <small>{p.examined} examples give a lower cost bound of {amount(p.lower)}. A separating panel may not exist. Try fewer trial measurements.</small>
    </div>}
    {attempt&&<div className="rgm-stack">
      <small>Replace any trials with one east probe candidate per yard at cost 3 each. Compare two error limits.</small>
      <div className="st-actions">
        <Action onClick={()=>attempt(2.5)}>Test ±2.5 kW</Action>
        <Action primary onClick={()=>attempt(2)}>Test ±2 kW</Action>
      </div>
    </div>}
    {p.status==="overlap"&&<Common p={p}/>}
    <small>{p.channels-p.proposed} installed · {p.proposed} trial · {p.work.calls} search {p.work.calls===1?"round":"rounds"}</small>
  </>;
}

export function Diagnosis({book,s,run,play}:{book:Book;s:Report;run?:Run;play:Play}){
  const units=useMemo(()=>resolve(assemble(book)),[book]);
  const [tab,choose]=useState<typeof tabs[number]>("Panel");
  const [editing,edit]=useState(false);
  const t=s.trace;
  const preset=regional(units);
  const regular=preset&&units.every(u=>u.definition==="yard"&&u.spec.basis.some(b=>b.path==="east.load"&&b.unit==="kwh/hour")&&
    s.request.observed?.[u.path+".east.load"]===undefined);
  const attempt=regular&&run?(n:number)=>run({...fixed(s),panel:{...s.request.panel,probes:[east(n)]}}):undefined;
  return <div className="st-block sc rgm">
    <div className="pg-line">
      <h3>Measurement plan</h3>
      {run&&t&&!editing&&<Action onClick={()=>edit(true)}>Edit plan</Action>}
    </div>
    {(!t||editing)&&<>
      <p>Find the cheapest readings that distinguish one target start from every passing start. Sensor errors can vary independently within closed intervals.</p>
      {run&&preset&&!t&&!s.coupling&&!s.quote.observed&&!s.changed&&!s.investment&&<div className="rg-focus">
        <b>Regional example</b>
        <small>Link shifts and district demand across 24 yards. Check if the installed sensors can detect an overloaded grid.</small>
        <div className="st-actions">
          <Action primary onClick={()=>run({trace:"held",drivers:preset,panel:{}})}>Trace regional shortage</Action>
        </div>
      </div>}
      {run?<Setup units={units} s={s} run={q=>{if(JSON.stringify(q)===JSON.stringify(s.request))edit(false);run(q);}} cancel={t?()=>edit(false):undefined}/>:
        <small>Open the model to start a new measurement study.</small>}
    </>}
    {t&&!editing&&<>
      <div className="pg-line rgm-summary">
        <b>{targetName[t.target]} · {amount(t.focus.count)}</b>
        <small>{amount(t.pairs)} target and pass {t.pairs==="1"?"pair":"pairs"}</small>
      </div>
      {toggleList(tabs,tab,choose,"Measurement results")}
      {tab==="Panel"?<><Plan t={t} play={play} attempt={attempt}/><Certificate s={s}/></>:tab==="Readings"?
        <Readings t={t} s={s} run={run} play={play}/>:<LoadMap t={t} play={play}/>}
      <small>Counts describe the declared loads and error bounds. Trial probes do not change the installed system.</small>
    </>}
  </div>;
}
