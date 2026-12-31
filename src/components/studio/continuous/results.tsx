"use client";

import {useState} from "react";
import {metrics} from "@/domain/studio/continuous/metrics";
import {Action} from "@/components/cloud/ui";
import type {Certified} from "@/domain/studio/continuous/record";
import type {Review,Check} from "@/domain/studio/continuous/solver";
import {Menu,Segments,saveFile} from "../controls";
import {brief,Range,when,words} from "./range";
import {Replay,type Player} from "./replay";

type Props={result:Certified;player:Player;refine:(gap?:number)=>void;tab:Tab;pick:(t:Tab)=>void};
type Tab="Range"|"Replay"|"Record";
function csv(r:Review,c:Check){
  const rows=c.cells.map(g=>[when(g.i,r.step),when(g.i+1,r.step),g.low,g.high,g.possible.join(" "),
    c.points[g.i+1].minimum,c.points[g.i+1].maximum,g.rateInner,g.rateOuter].join(","));
  return "from,until,lower_bound,upper_bound,unresolved_sides,end_minimum_upper,end_maximum_lower,rate_inner,rate_outer\n"+rows.join("\n")+"\n";
}

function Chart({r,c,replay}:{r:Review;c:Check;replay:()=>void}){
  const hot=c.firstViolation?.i??(c.firstPossible===null?(c.target.hi===undefined?c.trough.i:c.peak.i):c.firstPossible+1);
  const [at,move]=useState(hot);
  const {clock,step}=r;
  const current=c.points[at],span=at?c.cells[at-1]:null;
  const outside=!!current.outside.length,possible=!!(span?.possible.length||current.possible.length);
  return <div className="ct-flow ct-plot">
    <div className="ct-summary">
      <div><small>Lowest case</small>
        <strong title={"At most "+c.trough.atMost}>{brief(c.trough.atMost)}</strong>
        <span>at {when(c.trough.i,step)} {clock}</span></div>
      <div><small>Highest case</small>
        <strong title={"At least "+c.peak.atLeast}>{brief(c.peak.atLeast)}</strong>
        <span>at {when(c.peak.i,step)} {clock}</span></div>
      <div><small>Continuous range · {c.unit||"output"}</small>
        <strong title={c.low+" to "+c.high}>{brief(c.low)} to {brief(c.high)}</strong>
        <span>{r.plan.intervals-c.open} of {r.plan.intervals} intervals cleared</span></div>
    </div>
    <Range item={c} step={step} clock={clock} at={at} move={move}/>
    {c.earliest?.by&&<div className="ct-line">
      <small>First possible crossing window</small>
      <span title={c.earliest.from+" to "+c.earliest.by}>{brief(c.earliest.from,9)}–{brief(c.earliest.by,9)} {clock}</span>
    </div>}
    <div className="ct-jump">
      {c.firstPossible!==null&&<Action onClick={()=>move(c.firstPossible!+1)}>First open</Action>}
      {c.firstViolation&&<Action onClick={()=>move(c.firstViolation!.i)}>First crossing</Action>}
      <Action onClick={()=>move(c.trough.i)}>Low</Action>
      <Action onClick={()=>move(c.peak.i)}>High</Action>
      <Action onClick={replay}>Replay input</Action>
    </div>
    <div className="ct-line ct-inspection">
      <strong>{span?when(span.i,step)+"–":""}{when(at,step)} {clock}</strong>
      <span data-state={outside?"violation":possible?"inconclusive":"safe"}>{outside?"Outside at reading":possible?"Open interval":"Within limits"}</span>
    </div>
    <div className="ct-pair">
      {span&&<div><small>Continuous bound</small><div>{brief(span.low,9)} to {brief(span.high,9)}</div></div>}
      <div><small>Attainable bounds at {when(at,step)} {clock}</small>
        <div>{brief(current.minimum,9)} to {brief(current.maximum,9)}</div></div>
    </div>
    <small>Each endpoint can use a different set of inputs. The shaded band includes all times between readings. Values shown are rounded.</small>
  </div>;
}
function Evidence({result,c}:{result:Certified;c:Check}){
  const {review:r,receipt}=result;
  const {search}=receipt,{tail,reserve}=c;
  return <div className="ct-flow">
    <div className="ct-line">
      <h3>After {r.plan.duration} {r.clock}</h3>
      <span data-state={c.allTime}>{c.allTime==="safe"?"All future times covered":c.allTime==="violation"?"Earlier crossing":"No all-time guarantee"}</span>
    </div>
    {tail.extension?<p>From this horizon onward, the output remains between {brief(tail.extension.low,10)} and {brief(tail.extension.high,10)} {c.unit}. This uses the same held values and the declared rate bounds.</p>:
      <p>The response matrix does not establish contraction on this horizon. A longer run may give a tighter bound.</p>}
    <div className="ct-line"><small>Response norm bound · {tail.dimension} states</small><span>{brief(tail.contractionUpper,10)}</span></div>
    {reserve&&<>
      <h3>Common rate multiplier</h3>
      <small>Scale every disturbance at once for this output through {r.plan.duration} {r.clock}. Initial errors and held inputs stay unchanged.</small>
      {reserve.unrestricted?<p>Any finite multiplier fits this bound.</p>:reserve.failsAtZero?<p>Even zero disturbance permits a violation.</p>:<>
        <div className="ct-line"><span>Safe through</span><b>{reserve.safeThrough??"Unresolved"}</b></div>
        <div className="ct-line"><span>Crossing above</span><b>{reserve.failsAbove??"Unresolved"}</b></div>
        {reserve.driver&&<small>Choose Rate threshold in Replay and enter a multiplier above this value to test the crossing.</small>}
      </>}
      {c.inactive.length>0&&<p>No effect on this output from {c.inactive.map(k=>k.replace(/^\//,"")).join(", ")}. All projected derivatives cancel.</p>}
    </>}
    <h3>Refinement</h3>
    {r.earliest?.by&&<>
      <div>First crossing across all outputs · {r.earliest.from}–{r.earliest.by} {r.clock}</div>
      <small>Every allowed trajectory stays inside before the window. A recorded input crosses by its end. Other inputs may never cross.</small>
    </>}
    {search.maxGap!==undefined&&<small>Requested width {brief(search.maxGap,9)} {r.clock} · {search.stop==="tolerance"?"Reached":"See stop reason"}</small>}
    {search.passes.map(p=><div className="ct-line" key={p.intervals}><span>{p.intervals} intervals · {p.open} open across outputs</span><span data-state={p.status}>{words[p.status]}</span></div>)}
    <small>{search.total.toLocaleString("en-US")} work units · {search.stop==="budget"?"Budget reached":search.stop==="grid"?"Maximum intervals reached":search.stop==="resolved"?"Decision reached":search.stop==="tolerance"?"Time window narrowed":"Requested resolution"}</small>
    <details>
      <summary>Exact limits on the extrema</summary>
      <div className="ct-flow">
        <small>Minimum between {c.low} and {c.trough.atMost}</small>
        <small>Maximum between {c.peak.atLeast} and {c.high}</small>
      </div>
    </details>
    <h3>Calculation record</h3>
    <small>System {receipt.source}</small><small>Review {receipt.expected}</small>
    <small>Recheck the JSON against the same system revision. Recalculation is local. It cannot establish who supplied this file.</small>
    <div className="ct-jump">
      <Action onClick={()=>saveFile("continuous-review.json",JSON.stringify(receipt))}>Download JSON</Action>
      <Action onClick={()=>saveFile("continuous-metrics.json",JSON.stringify(metrics(receipt)))}>MLflow metrics</Action>
      <Action onClick={()=>saveFile("continuous-"+r.checks.indexOf(c)+".csv",csv(r,c),"text/csv")}>Intervals CSV</Action>
    </div>
    <small>The MLflow file includes numerical limits, ranges and pass counts. Treat it as workspace data. No upload occurs.</small>
  </div>;
}
export function Results({result,player,refine,tab,pick}:Props){
  const {review:r,receipt}=result;
  const [target,change]=useState(()=>Math.max(0,r.checks.findIndex(c=>c.status===r.status)));
  const c=r.checks[target];
  const first=c.firstPossible===null?null:when(c.firstPossible,r.step);
  const reason=c.firstViolation?"By "+brief(c.firstViolation.time,8)+" "+r.clock:
    first!==null?"Unresolved from "+first+" "+r.clock:c.allTime==="safe"?"All future times covered":"Through "+r.plan.duration+" "+r.clock;
  return <div className="ct-result">
    <div className="st-block ct-flow ct-status">
      <div className="ct-line">
        <div>
          <h3 data-state={c.status}>{words[c.status]}</h3>
          <small>{reason}</small>
        </div>
        <div className="ct-output">
          <Menu label="Inspect output" options={r.checks.map((item,i)=>({value:String(i),label:item.target.path+" · "+words[item.status]}))}
            value={String(target)} choose={s=>change(Number(s))}/>
        </div>
      </div>
      <div className="ct-line">
        <small>{r.checks.filter(x=>x.status==="safe").length} of {r.checks.length} outputs cleared · {receipt.search.passes.length} {receipt.search.passes.length===1?"pass":"passes"}</small>
        {r.earliest?.width&&Number(r.earliest.width)>0&&r.plan.intervals<4096&&receipt.search.stop!=="budget"&&
          <Action disabled={player.busy} onClick={()=>refine(r.plan.duration/Math.max(1024,2*r.plan.intervals))}>Narrow time</Action>}
        {r.status==="inconclusive"&&receipt.search.stop==="requested"&&r.plan.intervals<4096&&
          <Action primary disabled={player.busy} onClick={()=>refine()}>Refine bounds</Action>}
      </div>
    </div>
    <Segments values={["Range","Replay","Record"]} value={tab} onChange={pick} label="Continuous evidence"/>
    <div className="st-block ct-detail" key={target}>
      {tab==="Range"?<Chart c={c} r={r} replay={()=>pick("Replay")}/>:tab==="Replay"?
        <Replay c={c} target={target} r={r} player={player}/>:<Evidence result={result} c={c}/>}
    </div>
  </div>;
}
