"use client";

import {useLayoutEffect, useMemo, useRef, useState} from "react";
import {Action} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import {canonicalJson} from "@/domain/runs/version";
import {chart} from "@/domain/studio/allowance/plot";
import {certify, maxBytes, verify} from "@/domain/studio/allowance/record";
import {paths, project, solve, type Plan, type Query, type Result} from "@/domain/studio/allowance/solve";
import {capacity, type Demand} from "@/domain/studio/capacity";
import {MAX_QUANTITY} from "@/domain/studio/format";
import type {Assembly} from "@/domain/studio/assemble";
import {prettyUnit} from "@/domain/studio/evaluate";
import {message, useStudio} from "./context";
import {Field, instanceLabel, Menu, saveFile} from "./controls";
import "./allowance.css";

const n = (value: number) => value.toLocaleString("en-US");
const modes = ["First over", "Constraints", "Installations"] as const;

function initial(a: Assembly) {
  const counts = new Map<string,number>();
  for (const s of a.scopes.values()) counts.set(s.definition.id, (counts.get(s.definition.id) ?? 0) + 1);
  let focus = a.root;
  for (const s of a.scopes.values()) if (counts.get(s.definition.id)! > counts.get(focus.definition.id)!) focus = s;
  return focus.path;
}

function Profile({result,plan}: {result: Result; plan: Plan}) {
  const {limit,unit} = plan;
  const {x,y,path,upper,peak} = chart(result, limit);
  const point = result.probe ?? result.accepted ?? result.rejected!;
  return <figure className="allow-profile">
    <figcaption><span>Peak demand · {prettyUnit(unit)}</span><span>Limit {n(limit)}</span></figcaption>
    <div className="allow-plot"><svg viewBox="0 0 600 148" preserveAspectRatio="none" role="img"
      aria-label={"Peak demand reaches " + n(peak) + " at " + n(upper) + " units per copy. Limit " + n(limit) + "."}>
      <path className="allow-grid" d="M0 14H600M0 79H600M0 144H600M150 14V144M300 14V144M450 14V144"/>
      <path className="allow-cap" d={"M0 "+y(limit)+"H600"}/>
      <path className="allow-curve" d={path}/>
      <path className="allow-at" d={"M"+x(point.amount)+" 144V"+y(point.peak)}/>
    </svg>
    <span className="allow-dot" data-over={!point.fits}
      style={{left: 100*x(point.amount)/600+"%", top: 100*y(point.peak)/148+"%"}}/></div>
    <div><span>0</span><span>{plan.request.change==="replace"?"Total":"Extra"} per copy</span><span>{n(upper)}</span></div>
  </figure>;
}

function Evidence({result:r, plan}: {result: Result; plan: Plan}) {
  const [tab, select] = useState<typeof modes[number]>("First over");
  const [page, turn] = useState(0);
  const names = paths(plan.parts);
  const rejected = r.rejected;
  const problems = r.state==="incomplete";
  const lines = tab === "Constraints" && !problems;
  const ids = problems ? r.missing : tab==="Installations" ? r.targets : rejected!.contributors;
  const count = lines ? r.terms.length : ids.length;
  const start = Math.min(page, Math.floor(Math.max(0,count-1)/8))*8;
  return <div className="allow-evidence">
    {problems ? <div className="st-block"><h3>Declarations to complete</h3></div> :
      <nav className="st-segments" aria-label="Allowance evidence">
        {modes.map(t => <SurfaceButton key={t} aria-pressed={tab===t} onClick={()=>{select(t);turn(0);}}>{t}</SurfaceButton>)}
      </nav>}
    <div className="st-block">
      {!problems && <p>{lines ? "Each row gives a fixed charge and the number of copies that run together. The largest total sets peak demand." :
        tab==="Installations" ? "The same allowance applies at every listed installation." :
        "At "+n(rejected!.amount)+" per copy, "+n(rejected!.fixed)+" fixed + "+n(rejected!.copies)+" × "+n(rejected!.amount)+" = "+n(rejected!.peak)+". This is one combination over the limit."}</p>}
      <table aria-label={problems ? "Missing declarations" : tab}><thead><tr>
        {lines ? <><th>Copies</th><th>Fixed</th><th>Per copy</th></> :
          <><th>Installation</th><th>Fixed</th><th>{problems ? "Rule" : "Per copy"}</th></>}
      </tr></thead><tbody>
        {lines ? r.terms.slice(start,start+8).map(t => <tr key={t.copies}>
          <td>{n(t.copies)}</td><td>{n(t.fixed)}</td>
          <td>{t.fixed > plan.limit ? "Over" : t.maximum===null ? "No cap" : n(t.maximum)}</td>
        </tr>) : ids.slice(start,start+8).map(i => {
          const {own,selected} = plan.parts[i];
          return <tr key={i}><td>{names[i]||"Root"}</td><td>{own===null?"—":n(own)}</td>
            <td>{problems ? "Missing" : !selected ? "—" : tab==="Installations" ? r.maximum===null ? "Blocked" : n(r.maximum) : n(rejected!.amount)}</td></tr>;
        })}
      </tbody></table>
      {count>8 && <div className="st-inline">
        <small>{start+1}–{Math.min(start+8,count)} of {n(count)}</small>
        <Action disabled={!start} onClick={()=>turn(start/8-1)}>Previous</Action>
        <Action disabled={start+8>=count} onClick={()=>turn(start/8+1)}>Next</Action>
      </div>}
    </div>
  </div>;
}

function Findings({request, a, pool}: {request: Query; a: Assembly; pool: Demand}) {
  const plan = project(a,pool,request), r = solve(plan);
  const {probe,maximum,accepted,rejected} = r;
  const unit = prettyUnit(pool.unit);
  const count = n(r.targets.length)+(r.targets.length===1?" installation":" installations");
  return <div>
    <div className="st-block" aria-live="polite">
      <div className="st-strip"><h3>{request.change==="replace"?"Replacement limit":"Additional headroom"}</h3><small>{count}</small></div>
      <div className="st-reading" data-issue={maximum===null}>{maximum!==null ?
        <>{n(maximum)} <small>{unit} per copy</small></> : rejected ? "Already over limit" : "Incomplete coverage"}</div>
      {rejected ? <>
        <p>{accepted ? n(accepted.peak)+" of "+n(pool.limit)+" "+unit+" at the limit. " : ""}
          {n(rejected.amount)} per copy exceeds capacity by {n(rejected.peak-pool.limit)} {unit}.</p>
        {probe && <p className="allow-probe" data-issue={!probe.fits}>
          {n(probe.amount)} per copy {probe.fits?"fits":"exceeds the limit"} · {n(probe.peak)} {unit} total</p>}
        <Profile plan={plan} result={r}/>
      </> : <p>Declare the resource at {n(r.missing.length)} missing {r.missing.length===1?"installation":"installations"}.
        Record zero explicitly where the system holds none.</p>}
    </div>
    <Evidence plan={plan} result={r} key={request.path+"-"+request.copies+"-"+request.change}/>
  </div>;
}

export function Allowance({poolId}: {poolId: string}) {
  const {a,notify}=useStudio();
  const current=useRef<Assembly|null>(a);
  const file=useRef<HTMLInputElement>(null);
  const [path, choose]=useState(()=>initial(a));
  const [copies, apply]=useState<Query["copies"]>("definition");
  const [change, set]=useState<Query["change"]>("replace");
  const [value, ask]=useState("");
  const [pending, wait]=useState(false);
  const [checked, mark]=useState<{assembly:Assembly; label:string}>();
  const pool=useMemo(()=>capacity(a).find(d=>d.id===poolId)!,[a,poolId]);
  useLayoutEffect(()=>{current.current=a;return ()=>{current.current=null;};},[a]);
  const amount=value.trim()==="" ? undefined : Number(value);
  const valid=amount===undefined || (Number.isInteger(amount)&&amount>=0&&amount<=MAX_QUANTITY);
  const request={pool:pool.id,path,copies,change,...(amount===undefined?{}:{ask:amount})};
  const focus=a.scopes.get(path);
  const scopes=Array.from(a.scopes.values());
  const count=scopes.filter(s=>s.definition.id===focus?.definition.id).length;
  const clear=()=>mark(undefined);
  async function transfer(input?: File, proof=false) {
    if (pending) return;
    clear();wait(true);
    try {
      if (input && input.size>maxBytes) throw Error("Choose a report under 1 MiB.");
      const doc=input?await verify(a,await input.text()):await certify(a,request);
      if(current.current!==a) return;
      if(input){
        const q=doc.plan.request;
        if(q.pool!==pool.id) throw Error("Select the resource "+q.pool+" before checking this report.");
        choose(q.path);apply(q.copies);set(q.change);ask(q.ask?.toString()??"");
        mark({assembly:a,label:"Rechecked · "+doc.expected.slice(3,13)});
      } else if (proof) {
        const {ledger,render}=await import("@/domain/studio/allowance/proof");
        if(current.current===a) saveFile("Allowance.lean",render(ledger(doc)),"text/plain");
      } else saveFile("fabric1-allowance-"+doc.expected.slice(3,13)+".json",canonicalJson(doc));
    }catch(e){if(current.current===a)notify(message(e),true);}
    finally{wait(false);}
  }
  return <div className="allow-layout">
    <div className="st-block st-list">
      <h3>Study setup</h3>
      <Menu label="Installation" options={scopes.map(s=>({value:s.path||"/",label:instanceLabel(s)}))}
        disabled={pending} value={path||"/"} choose={v=>{clear();choose(v==="/"?"":v);}}/>
      <Menu label="Apply to" options={[{value:"one",label:"This installation"},{value:"definition",label:"All copies ("+n(count)+")"}]}
        disabled={pending} value={copies} choose={v=>{clear();apply(v as Query["copies"]);}}/>
      <Menu label="Allowance" value={change} disabled={pending} choose={v=>{clear();set(v as Query["change"]);}}
        options={[{value:"replace",label:"Replace whole subsystem"},{value:"increase",label:"Add to current demand"}]}/>
      <Field label={"Test amount per copy ("+prettyUnit(pool.unit)+")"} type="number" min={0} max={MAX_QUANTITY}
        step={1} placeholder="Optional" disabled={pending} value={value} onChange={e=>{clear();ask(e.currentTarget.value);}}/>
      <small>{change==="replace"?"Each replacement must cover its entire subtree within this amount.":"Add this much to each selected installation. Existing child reservations stay in place."}</small>
      <div className="st-actions">
        <Action disabled={pending||!valid||!focus} onClick={()=>transfer()}>Export JSON</Action>
        <Action disabled={pending||!valid||!focus} onClick={()=>transfer(undefined,true)}>Export Lean</Action>
        <Action disabled={pending} onClick={()=>file.current?.click()}>Check file</Action>
        <input type="file" hidden ref={file} aria-label="Check allowance report" accept=".json,application/json"
          onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void transfer(f);}}/>
      </div>
      {checked?.assembly===a && <small role="status">{checked.label}</small>}
      <small>Lean checks the numeric tree when all retained charges are declared.</small>
      <small>Uses the current design and declared overlap for this resource. The file includes installation paths. Checking it requires this revision.</small>
    </div>
    {!focus || !valid ? <div className="st-block" role="alert">{focus?"Enter a whole number from 0 to "+n(MAX_QUANTITY)+".":"Choose an installed system."}</div> :
      <Findings a={a} pool={pool} request={request}/>}
  </div>;
}
