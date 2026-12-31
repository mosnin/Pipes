import { SurfaceButton } from "@/components/ui/button";
import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {prettyUnit} from "@/domain/studio/evaluate";
import type {Diagnosis,Target} from "@/domain/studio/scale/diagnose";
import type {Report} from "@/domain/studio/scale/receipt";
import {Menu} from "../controls";
import type {Run} from "./inputs";
import {amount,pct} from "./profiles";

type Result=Diagnosis["installed"][number]["loads"][number];
type Play=(id:string)=>void;
const load=(n:number)=>n?"Load "+n:"Nominal";
const labels={held:"Over capacity",fit:"Within limits",local:"Local misses",unknown:"Unresolved"};

function Count({v,play}:{v:Result;play:Play}){
  return <div className="rgm-counts">
    {(Object.keys(labels) as (keyof Result)[]).map(key=><div key={key} className="pg-line" data-reading-result={key}>
      <span>{labels[key]}</span><b>{amount(v[key].count)}</b>
      {v[key].first!==undefined&&<Action onClick={()=>play(v[key].first!)} aria-label={"Replay "+labels[key]}>Replay</Action>}
    </div>)}
  </div>;
}

function total(v:Result,k:Target){
  return k==="miss"?BigInt(v.local.count)+BigInt(v.held.count):BigInt(v[k].count);
}

function State({t,play}:{t:Diagnosis;play:Play}){
  const [driver,set]=useState(0);
  const [choice,select]=useState(0);
  const rule=t.conditions[driver];
  return <>
    <div className="rgm-grid">
      <Menu label="Shared condition" options={t.conditions.map((v,i)=>({value:String(i),label:v.id}))} value={String(driver)}
        choose={v=>{set(Number(v));select(0);}}/>
      <Menu label="State" options={rule.states.map((v,i)=>({value:String(i),label:v.state}))} value={String(choice)} choose={v=>select(Number(v))}/>
    </div>
    <small>{amount(rule.ambiguous)} target and pass pairs share the same {rule.id} state.</small>
    <Count v={rule.states[choice]} play={play}/>
  </>;
}

export function LoadMap({t,play}:{t:Diagnosis;play:Play}){
  const [active,choose]=useState(()=>[0,Math.max(0,t.installed[0].loads.findIndex(v=>total(v,t.target)>0n))]);
  const [mode,display]=useState("target");
  const rows=t.installed;
  const max=Math.max(...rows.map(r=>r.loads.length));
  const member=rows[active[0]];
  const value=member.loads[active[1]];
  const aim=mode==="target";
  const sum=aim?t.focus.count:rows[0].loads.reduce((v,w)=>v+BigInt(w.fit.count),0n).toString();
  return <>
    <div className="pg-line">
      <b>Share by installation</b>
      <div className="st-actions">
        <Action aria-pressed={aim} onClick={()=>display("target")}>Target</Action>
        <Action aria-pressed={!aim} onClick={()=>display("fit")}>Passing</Action>
      </div>
    </div>
    <small>{sum==="0"?"There are no starts in this group.":sum==="1"?"One start remains. Select a load at any installation for counts.":"Each row divides "+amount(sum)+" "+(aim?"target":"passing")+" starts among the loads at one installation. Select a cell for counts."}</small>
    <div className="sc-matrix rgm-map" tabIndex={0} role="region" aria-label="Load map">
      <table>
        <thead><tr><th scope="col">Installation</th>{Array.from({length:max},(_,i)=><th scope="col" key={i}>{load(i)}</th>)}</tr></thead>
        <tbody>{rows.map((r,i)=><tr key={r.path}>
          <th scope="row">{r.path||"Root"}</th>
          {Array.from({length:max},(_,j)=>{
            const v=r.loads[j];
            if(!v)return <td key={j}>—</td>;
            const n=aim?total(v,t.target).toString():v.fit.count;
            const percent=pct(n,sum);
            return <td key={j}><SurfaceButton type="button" data-count={n} data-share={n==="0"?"none":n===sum?"all":"part"}
              aria-pressed={active[0]===i&&active[1]===j} onClick={()=>choose([i,j])}
              aria-label={(r.path||"Root")+" · "+load(j)+" · "+percent}>{percent}</SurfaceButton></td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
    <div className="pg-line"><b>{member.path||"Root"} · {load(active[1])}</b><small>{member.definition}</small></div>
    <Count v={value} play={play}/>
    {!!t.conditions.length&&<State t={t} play={play}/>}
  </>;
}

export function fixed(s:Report){
  const q={...s.request};
  if(q.budget!==undefined){
    delete q.budget;delete q.prices;
    q.limits=Object.fromEntries(s.pools.map(p=>[p.id,p.proposed]));
  }
  return q;
}

export function Readings({t,s,run,play}:{t:Diagnosis;s:Report;run?:Run;play:Play}){
  const [at,set]=useState(0);
  const [active,choose]=useState(0);
  const readings=t.readings;
  if(!readings.length)return <small>No unmeasured sensors remain in these plans.</small>;
  const row=readings[at];
  const ex=row.example;
  const unit=prettyUnit(row.unit);
  const v=row.options[active];
  function apply(x:number){
    const observed={...s.request.observed,[row.path]:x};
    run?.({...fixed(s),observed,panel:{}});
  }
  return <>
    <div className="sc-note">
      <b>Choose one reading</b>
      <small>Compare all target starts with all passing starts. Readings are ranked by the fewest pairs that could still look alike, then by the worst single reading and cost.</small>
    </div>
    <Menu label="Ranked sensor" value={String(at)} choose={v=>{set(Number(v));choose(0);}}
      options={readings.map((r,i)=>({value:String(i),label:(i+1)+". "+r.path}))}/>
    <div className="rg-focus">
      <div className="pg-line"><span>Ambiguous pairs</span><b>{amount(row.ambiguous)} / {amount(t.pairs)}</b></div>
      <div className="pg-line"><span>Worst single reading</span><b>{amount(row.worst)} pairs</b></div>
      <small>±{row.tolerance} {unit} · cost {amount(row.cost)}</small>
      {ex&&<div className="pg-line"><small>Both can read {ex.reading} {unit}</small>
        <div className="st-actions">
          <Action onClick={()=>play(ex.target)}>Replay target</Action>
          <Action onClick={()=>play(ex.fit)}>Replay pass</Action>
        </div>
      </div>}
    </div>
    {!!v&&<>
      <small>Each value represents a distinct set of compatible loads. The same start can appear under more than one reading.</small>
      <div className="st-actions" role="group" aria-label="Possible readings">
        {row.options.map((o,i)=><Action key={i} aria-pressed={i===active} onClick={()=>choose(i)}>{o.reading} {unit}</Action>)}
      </div>
      <small>{v.loads.map(load).join(" · ")}</small>
      <Count v={v} play={play}/>
      {run&&<div className="rgm-stack">
        <small>Filter at the displayed limits. This starts a fresh measurement plan with the first remaining target and no trial probes.</small>
        <div className="st-actions"><Action primary onClick={()=>apply(v.reading)}>Apply reading</Action></div>
      </div>}
    </>}
  </>;
}
