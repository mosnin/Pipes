"use client";
import {useLayoutEffect,useRef,useState} from "react";
import {Action,canEdit} from "@/components/cloud/ui";
import {useCloud} from "@/components/cloud/data";
import {useShell} from "@/components/shell/preferences";
import type {Plan} from "@/domain/studio/stability/solve";
import {eligible,bytes,certificate} from "@/domain/studio/stability/record";
import {CheckTabs} from "../checks";
import {useStudio} from "../context";
import {Head,saveFile,toggleList} from "../controls";
import {Chart,Boundaries,status} from "./chart";
import {Proof,Settings,Impulse} from "./plan";
import {Subsets,RangeTable,TestSetting} from "./range";
import {useStability} from "./use-stability";
import {SwitchView} from "../switching/view";
import {Histories} from "../reach/page";
import {PropagationPage} from "../propagation/page";
import {TestPlan} from "../diagnosis/view";
import {MatchView} from "../equivalence/view";
import type {Ready} from "./worker";
import "../invariance/limits.css";
import "./stability.css";

const tabs=["Dynamics","Coupling","Range","Evidence","Plan"] as const;
type Tab=typeof tabs[number]|"Disturbance";
function csv({result:r,trace}:Ready){
  if(!trace)return;
  const rows=[["elapsed",...trace.series.map(q=>r.coordinates[q.id].path)].join(",")];
  for(let i=0;i<=240;i++)rows.push([i*trace.pulse.duration/240,...trace.series.map(q=>q.values[i])].join(","));
  saveFile("disturbance.csv",rows.join("\n")+"\n","text/csv");
}
export function StabilityView(){
  const {a,historyInput}=useStudio();
  const {params}=useCloud();
  const [switching,setSwitching]=useState(()=>params.get("panel")==="switching"||(!params.has("panel")&&!!a.book.switching));
  const [history,setHistory]=useState(()=>!!historyInput||params.get("panel")==="histories"||(!params.has("panel")&&params.get("example")==="drift"&&!!a.book.propagation));
  const [match,setMatch]=useState(()=>params.get("panel")==="match");
  const [propagation,setPropagation]=useState(()=>params.get("panel")==="propagation"||(!params.has("panel")&&!!a.book.propagation));
  const [lab,setLab]=useState(()=>params.get("panel")==="experiments");
  const compare=()=>setMatch(true);
  const feedback=()=>{setPropagation(true);setHistory(false);};
  if(history)return <Histories feedback={feedback} back={()=>{setHistory(false);setPropagation(false);}}/>;
  if(propagation)return <PropagationPage back={()=>setPropagation(false)} histories={()=>setHistory(true)}/>;
  if(lab)return <TestPlan back={()=>{setLab(false);compare();}}/>;
  const fixed=()=>{setMatch(false);setSwitching(false);};
  const regimes=()=>{setMatch(false);setSwitching(true);};
  if(match)return <MatchView fixed={fixed} switching={regimes}/>;
  return switching?<SwitchView fixed={fixed} compare={compare}/>:<FixedView switching={regimes} compare={compare} propagation={()=>setPropagation(true)}/>;
}
function FixedView({switching,compare,propagation}:{switching:()=>void;compare:()=>void;propagation:()=>void}){
  const {a,change}=useStudio();
  const {guest,params}=useCloud();
  const {role}=useShell();
  const {data,issue,warn,busy,run,cancel}=useStability();
  const [exact,toggle]=useState(false);
  const [tab,select]=useState<Tab>(()=>tabs.find(t=>t.toLowerCase()===params.get("panel"))??"Dynamics");
  const input=useRef<HTMLInputElement>(null),scroll=useRef<HTMLDivElement>(null);
  const s=data?.result;
  useLayoutEffect(()=>{scroll.current?.scrollTo({top:0});},[tab]);
  const solve=(plan?:Plan)=>{
    const pulse=data?.trace?.pulse;
    const compatible=s&&plan&&s.plan.scope===plan.scope&&JSON.stringify(s.plan.keep)===JSON.stringify(plan.keep);
    run({kind:"solve",plan,pulse:compatible?pulse:undefined});
  };
  const detail=s?(s.plan.keep?"Selected groups":s.tree.find(t=>t.path===s.plan.scope)?.name)+" · "+s.ids.length+
    (s.ids.length===1?" state":" states")+" · "+s.selected.blocks.length+(s.selected.blocks.length===1?" group":" groups"):"Continuous affine dynamics";
  const canKeep=s&&eligible(s)&&Object.entries(s.plan.settings).some(([p,v])=>a.controls.get(p)!==v)&&!issue&&!busy&&(guest||canEdit(role));
  const decays=s?.range?.bands.filter(b=>!b.growing).length;
  const name="stability-"+data?.file.expected.slice(4,12);
  const download=()=>{
    if(!data||!s)return;
    const text=JSON.stringify(certificate(data.file,s));
    if(new TextEncoder().encode(text).length>bytes)return warn("The certificate exceeds 2 MiB. Export the compact replay.");
    saveFile(name+"-certificate.json",text);
  };
  const controls=s&&{s,busy:!!busy,exact,solve};
  return <div ref={scroll} className="st-scroll iv fb" aria-busy={!!busy}>
    <CheckTabs/>
    <Head title="Feedback stability" detail={detail}>
      <input ref={input} aria-label="Stability replay" type="file" disabled={!!busy} hidden accept=".json,application/json"
        onChange={async e=>{
          const file=e.target.files?.[0];e.target.value="";
          if(!file)return;
          if(file.size>bytes)return warn("Use a stability file under 2 MiB.");
          try{const text=await file.text();select("Dynamics");run({kind:"restore",text});}
          catch{warn("Could not read this stability file.");}
        }}/>
      <Action onClick={propagation}>Propagation</Action>
      <Action onClick={switching}>Regime changes</Action>
      <Action onClick={compare}>Compare responses</Action>
      <Action disabled={!!busy} onClick={()=>input.current?.click()}>Open replay</Action>
      {data&&<Action disabled={!!busy} onClick={()=>saveFile(name+".json",JSON.stringify(data.file))}>Export replay</Action>}
      {data&&canKeep&&<Action primary onClick={()=>run({kind:"save",file:data.file})}>Keep settings</Action>}
    </Head>
    {busy&&<div role="status" className="st-strip">Checking feedback groups…<Action onClick={cancel}>Cancel</Action></div>}
    {issue&&<p role="alert" className="iv-warning">{issue}{data?" The last completed result remains visible.":""}</p>}
    {!s&&!busy&&<p className="iv-note">Use signed affine rates with finite lags. For other models, test a disturbance over a finite interval.
      {" "}<Action onClick={()=>change("Response")}>Shock response</Action>{" "}
      <a href="https://docs.admetos.si/pipes/lab#/studio?example=regulator&view=stability" target="_blank" rel="noopener noreferrer">Try Fleet dispatcher</a></p>}
    {data&&s&&controls&&<>
      <div className="iv-nav">
        {toggleList(tabs,tab==="Disturbance"?"Dynamics":tab,select,"Stability analysis")}
        {tab==="Dynamics"&&data.trace?<Action disabled={!!busy} onClick={()=>csv(data)}>Export CSV</Action>:
        tab!=="Disturbance"&&tab!=="Plan"&&<Action aria-pressed={exact} onClick={()=>toggle(!exact)}>{exact?"Decimals":"Fractions"}</Action>}
      </div>
      <div className="fb-verdict" aria-live="polite" data-state-name={status(s.selected)}>
        <strong>{status(s.selected)}</strong>
        <div><i/>{s.selected.growing} growing</div><div><i/>{s.selected.axis} on axis</div><div><i/>{s.selected.decaying} decaying</div>
        {tab==="Evidence"?<Action disabled={!!busy} onClick={download}>Export certificate</Action>:
          <Action onClick={()=>select("Evidence")}>Check evidence</Action>}
      </div>
      {data.warning&&tab==="Dynamics"&&<p className="iv-warning" role="alert">{data.warning}</p>}
      <div key={data.file.expected}>
        {tab==="Dynamics"&&<div className="fb-layout fb-dynamics">
          <div>
            <Boundaries s={s} inspect={solve} busy={!!busy}/>
            <TestSetting {...controls}/>
            {s.range&&<div className="st-strip"><small>{decays} {decays===1?"decay interval":"decay intervals"}</small>
              <Action onClick={()=>select("Range")}>View range</Action></div>}
            <div className="st-strip"><small>Group interactions</small><Action onClick={()=>select("Coupling")}>Compare groups</Action></div>
          </div>
          <div className="iv-side"><Chart data={data} adjust={()=>select("Disturbance")}/></div>
        </div>}
        {tab==="Disturbance"&&<Impulse data={data} busy={!!busy} simulate={pulse=>{select("Dynamics");run({kind:"solve",plan:s.plan,pulse});}}/>}
        {tab==="Range"&&<RangeTable {...controls}/>}
        {tab==="Coupling"&&<Subsets {...controls}/>}
        {tab==="Evidence"&&<Proof s={s} exact={exact}/>}
      </div>
    </>}
    {(tab==="Plan"||(!s&&!busy))&&<Settings key={data?.file.expected??"initial"} s={s} busy={!!busy} solve={plan=>{select("Dynamics");solve(plan);}}/>}
  </div>;
}
