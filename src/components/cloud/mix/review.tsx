"use client";

import {useMemo,useState} from "react";
import {Input} from "@/components/ui/input";
import {Segmented} from "@/components/ui/segmented";
import {Select} from "@/components/ui/select";
import {SurfaceButton} from "@/components/ui/button";
import {admissions,type MixRow} from "@/domain/evals/mix-examples";
import {mixReview,type Options,type Reference,type Result} from "../../../../integrations/fabric1/work-mix.mjs";
import {saveFile} from "../../studio/controls";
import {Action,Notice} from "../ui";
import {amount,interval,MixChart,percent,point,shift} from "./chart";
import "./work-mix.css";

type Side="lower"|"upper";
const sides=[{value:"lower" as const,label:"Lower"},{value:"upper" as const,label:"Upper"}];
const choices=[
  {value:"before",label:"Earlier starts"},{value:"after",label:"Later starts"},
  {value:"pooled",label:"Both periods"},{value:"equal",label:"Equal shares"},{value:"custom",label:"Custom weights"}
];
function verdict(r:Result){
  if(r.verdict==="holds")return "Target holds";
  if(r.verdict==="misses")return "Below target";
  return "Unresolved";
}

function Groups({r,rows,side}:{r:Result;rows:MixRow[];side:Side}){
  const [show,take]=useState(12);
  const witness=r[side];
  return <div className="wm-groups">
    <div className="wm-line"><h2>Group detail</h2><span>{rows.length} {rows.length===1?"group":"groups"}</span></div>
    <div className="wm-data wm-titles" aria-hidden="true">
      <span>Group</span><span>Before</span><span>After</span><span>Change</span><span>Share · {side}</span>
    </div>
    {r.groups.slice(0,show).map((item,i)=>{
      const group=rows[i];
      const nums=(key:"before"|"after")=>{
        const [n,d,u]=group[key];
        return <span className="wm-n" data-count={key}><small>{key==="before"?"Before":"After"}</small>
          <b>{n?amount(d)+" / "+amount(n):"No starts"}</b><em>{u?amount(u)+" open":n?percent(d/n):"Unknown"}</em>
        </span>;
      };
      return <div className="wm-data wm-entry" key={i}>
        <span><b>{group.label}</b><em>{percent(r.referenceShares[i])} of reference</em></span>
        {nums("before")}{nums("after")}
        <span><small>Change</small><b data-effect="">{interval(item.difference)}</b></span>
        <span className="wm-share"><small>Share · {side}</small>
          <b>{percent(witness.shares[i])}</b>
          <span className="wm-track" aria-hidden="true">
            <i style={{width:(witness.shares[i]*100)+"%"}}/>
            <i style={{left:r.referenceShares[i]*100+"%"}}/>
          </span>
        </span>
      </div>;
    })}
    {rows.length>show&&<Action onClick={()=>take(show+20)}>Show more groups</Action>}
    <p>Delivered / starts. Each open result can count as delivered or missed. With no starts, delivery can range from 0 to 100%. The tick marks the reference share.</p>
  </div>;
}

function Split({r,rows,side,change}:{r:Result;rows:MixRow[];side:Side;change:(value:Side)=>void}){
  const details=r[side];
  const [show,more]=useState(5);
  return <section className="wm-transfer">
    <div className="wm-line">
      <h3>One possible mix</h3>
      <Segmented<Side> size="sm" value={side} onValueChange={change} options={sides} label="Range endpoint"/>
    </div>
    <div className="wm-line"><span>{percent(details.moved)} moved</span>
      <strong data-endpoint="">{point(r.bounded[side==="lower"?0:1])} pp</strong>
    </div>
    {details.moves.slice(0,show).map(([from,to,share])=><div className="wm-move" key={from}>
      <span>{rows[from].label} → {rows[to].label}</span><b>{percent(share)}</b>
    </div>)}
    {details.moves.length>show&&<SurfaceButton surface="mixQuiet" onClick={()=>more(show+10)}>Show more shifts</SurfaceButton>}
    <p>{details.moves.length?"Shares are fractions of all starts.":"This endpoint needs no shift."} {r.open[0]+r.open[1]>0&&(side==="lower"?
      "Open starts favor the earlier period here.":"Open starts favor the later period here.")}</p>
  </section>;
}

type Props={rows:MixRow[];initial:Options;live?:boolean;edit?:(settings:Options)=>void;onLoad?:()=>void};
export function WorkReview({rows,initial,live=false,edit,onLoad}:Props){
  const [reference,setRef]=useState<Reference>(initial.reference??"before");
  const [goal,setGoal]=useState(String((initial.targetBP??500)/100));
  const [shiftText,setShift]=useState(String((initial.shiftBP??1000)/100));
  const [side,change]=useState<Side>("lower");
  const custom=reference==="custom";
  const quote=useMemo(()=>{
    try{
      const input=(s:string)=>s.trim()&&Number.isFinite(Number(s))&&/^[-+]?\d{1,3}(?:\.\d{0,2})?$/.test(s)?
        Math.round(Number(s)*100):NaN;
      const shiftBP=input(shiftText),targetBP=input(goal);
      if(!Number.isFinite(targetBP)||targetBP< -10000||targetBP>10000)
        throw Error("Choose a target between −100 and 100 points with up to two decimal places.");
      if(!Number.isFinite(shiftBP)||shiftBP<0||shiftBP>10000)
        throw Error("Choose a shift from 0 to 100% with up to two decimal places.");
      const file=admissions(rows);
      const review=mixReview(file,{reference,shiftBP,targetBP,...(custom?{weights:rows.map(g=>g.weight)}:{})});
      return {review};
    }catch(e){return {error:e instanceof Error?e.message:"Check the point target, weights and counts."};}
  },[goal,shiftText,reference,custom,rows]);
  const {review}=quote;
  const r=review?.result;
  function set(v:number){setShift(String(v/100));}
  const critical=Math.max(r?.firstHitBP??0,r?.firstMissBP??0);
  const toThreshold=critical>0&&critical!==r?.shiftBP;
  const missing=r?[...new Set([...r.missingBefore,...r.missingAfter])].map(i=>rows[i].label):[];
  const hasOpen=!!r&&(r.open[0]+r.open[1]>0);
  return <section className="wm" aria-label="Compare delivery">
    <div className="wm-controls">
      <label>Reference mix<Select size="sm" value={reference} aria-label="Reference mix"
        options={live?choices.slice(0,4):choices} onValueChange={v=>setRef(v as Reference)}/></label>
      <label>Target gain · pp<Input type="number" density="compact" value={goal} min={-100} max={100} step={.01}
        aria-label="Target gain" onChange={e=>setGoal(e.target.value)}/></label>
      <label>Shift limit · %<Input type="number" density="compact" value={shiftText} min={0} max={100} step={.01}
        aria-label="Shift limit" onChange={e=>setShift(e.target.value)}/></label>
      <div className="cloud-actions">
        {edit&&<Action onClick={()=>edit(review?.settings??initial)}>Edit starts</Action>}
        {onLoad&&<Action onClick={onLoad}>Load file</Action>}
        <Action disabled={!review} onClick={()=>{if(review)saveFile("fabric1-work-mix.json",JSON.stringify(review));}}>Save review</Action>
      </div>
    </div>
    {!r?<div className="wm-problem"><Notice>{quote.error}</Notice></div>:<>
      <div className="wm-summary" aria-live="polite">
        <div><small>Observed change</small><strong data-metric="raw">{interval(r.raw)}</strong></div>
        <div><small>Same mix</small><strong data-metric="fixed">{interval(r.fixed)}</strong></div>
        <div><small>With shift</small><strong data-metric="bounded">{interval(r.bounded)}</strong></div>
        <div data-verdict={r.verdict}><small>Target {point(r.targetBP/10000)} pp</small><strong data-metric="verdict">{verdict(r)}</strong></div>
      </div>
      <div className="wm-grid">
        <div className="wm-graph">
          <MixChart result={r} change={set}/>
          <div className="wm-line wm-slider">
            <Input density="compact" type="range" min="0" max="10000" step="1" aria-label="Move share of starts" aria-valuetext={percent(r.shiftBP/10000)}
              value={r.shiftBP} onChange={e=>set(e.target.valueAsNumber)}/>
            <strong>{percent(r.shiftBP/10000)}</strong>
          </div>
          {r.reverses&&<p className="wm-caution">The direction reverses at the reference mix.{r.reversesThroughout&&" It remains reversed throughout the allowed shift."}</p>}
          {!!missing.length&&<p className="wm-caution">Missing observations for {missing.join(", ")}. These groups represent {percent(r.unsupported)} of the reference.</p>}
          {hasOpen&&<p className="wm-caution">{r.open[0]} earlier and {r.open[1]} later starts remain open. Both endpoints include those outcomes.</p>}
        </div>
        <aside className="wm-inspector">
          <h2>Decision limits</h2>
          <dl>
            <div><dt>First possible miss</dt><dd data-metric="miss">{shift(r.firstMissBP)}</dd></div>
            <div><dt>First possible hit</dt><dd data-metric="hit">{shift(r.firstHitBP)}</dd></div>
            <div><dt>Any common mix</dt><dd data-metric="any">{interval(r.any)}</dd></div>
            <div><dt>Mix contribution</dt><dd data-metric="composition">{interval(r.composition)}</dd></div>
          </dl>
          <div className="wm-actions">
            {toThreshold&&<Action onClick={()=>set(critical)}>Test {percent(critical/10000)} shift</Action>}
            <SurfaceButton surface="mixQuiet" disabled={r.shiftBP===0} onClick={()=>set(0)}>No shift</SurfaceButton>
          </div>
          <Split r={r} rows={rows} side={side} change={change}/>
        </aside>
        <Groups r={r} rows={rows} side={side}/>
        <div className="wm-reading">
          <h3>Reading this comparison</h3>
          <p>Delivery counts completions without correction. The same mix uses one set of group shares in both periods. Mix contribution measures the remaining change due to different shares.</p>
          <p>The range covers the allowed shifts and unresolved results. It does not account for sampling error or establish cause. Targets use exact counts. Displayed changes are rounded to percentage points (pp).</p>
          <p>Files omit group names and individual records. Counts can still be sensitive.</p>
          <a className="ref" href="https://docs.admetos.si/pipes/work-mix" target="_blank" rel="noreferrer">Read the method</a>
        </div>
      </div>
    </>}
  </section>;
}
