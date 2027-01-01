"use client";

import { SurfaceButton } from "@/components/ui/button";
import { useState } from "react";
import type { BenchmarkResult } from "@/domain/cloud/benchmark";
import { useCloud } from "./data";
import { CutoffComparison } from "./cutoff-comparison";
import { Action, CloudLink, Jump, cost } from "./ui";
import "./feedback.css";

type Trial = BenchmarkResult["trials"][number];
type Fate = "right" | "retry" | "wrong" | "held";
const order: Fate[] = ["right", "retry", "wrong", "held"];
const names: Record<Fate,string> = {right:"Correct",retry:"Revise",wrong:"Wrong",held:"No release"};
function path(trial: Trial) {
  const first = trial.rounds?.[0]?.correct;
  const steps: Fate[] = [first === undefined ? "held" : first ? "right" : "wrong"];
  let end: Fate | undefined;
  for (const r of trial.rounds ?? []) {
    if (r.state === "accepted") end = r.correct ? "right" : "wrong";
    else if (r.state !== "revise" && !end) end = "held";
    steps.push(end ?? "retry");
  }
  return steps;
}

const curve = (x:number,y:number,to:number,target:number) => {
  const m = (x+to)/2;
  return "C"+m+" "+y+" "+m+" "+target+" "+to+" "+target;
};
/** Each row contributes the same width on every boundary. Stick with the
 * first exit, even where later tasks are marked skipped. */
function Ribbons({trials,focus}:{trials:Trial[];focus:number}) {
  const samples = trials.map(path);
  const n = samples[0].length;
  const unit = 92/samples.length;
  const w = 130*(n-1)+8;
  const x = (j:number) => 4+j*130;
  const parts = samples[0].map((_,j) => {
    let y = 2;
    const counts = order.map(f => ({f, ids:samples.flatMap((p,id)=>p[j]===f?[id]:[])}));
    return counts.filter(b=>b.ids.length).map(b=>{
      const row = {...b, y, height:b.ids.length*unit};
      y += row.height+9;
      return row;
    });
  });
  const links = parts.slice(0,-1).map((left,j) => {
    const next = parts[j+1];
    const dest = next.map(b=>b.y);
    return left.flatMap(b=>{
      let start=b.y;
      return next.flatMap((c,k)=>{
        const ids = b.ids.filter(i=>samples[i][j+1]===c.f);
        if (!ids.length) return [];
        const target=dest[k], dy=unit*ids.length;
        const a=x(j), z=x(j+1);
        const shape="M"+a+" "+start+curve(a,start,z,target)+" V"+(target+dy)+curve(z,target+dy,a,start+dy)+" Z";
        start+=dy;
        dest[k]+=dy;
        return [{shape,f:c.f,ids,mid:"M"+a+" "+(start-dy/2)+curve(a,start-dy/2,z,target+dy/2)}];
      });
    });
  });
  const summary=parts.map((group,i)=>(i?"Round "+i:"First answer")+" "+group.map(b=>names[b.f]+" "+b.ids.length).join(", ")).join(". ");
  return <div className="iteration-scroll" tabIndex={0} role="region" aria-label="Review outcomes by round">
    <div className="iteration-river" style={{minWidth:Math.max(246,n*74)}}>
      <div className="iteration-labels">{parts.map((p,i)=><span key={i}>{i?"Review "+i:"First answer"}</span>)}</div>
      <svg role="img" aria-label={summary} width="100%" height="124" viewBox={"0 0 "+w+" 124"} preserveAspectRatio="none">
        {links.map((set,j)=>set.map(({shape,f,ids},k)=><path d={shape} className={"state-"+f} key={j+"."+k}
          fill="currentColor" opacity={focus<0 ? .38 : ids.includes(focus) ? .42 : .1}/>))}
        {focus>=0 && links.map((set,j)=>set.map(({mid,f,ids},k)=>ids.includes(focus)?
          <path key={j+"-"+k} d={mid} className={"state-"+f} fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke" strokeWidth={2.5}/>:null))}
        {parts.map((set,j)=>set.map(({f,y,height,ids})=><rect key={j+"."+f} className={"state-"+f}
          x={x(j)-3} y={y} width={6} height={height} fill="currentColor" rx={1} opacity={focus<0||ids.includes(focus)?1:.42}/>))}
      </svg>
      <div className="iteration-labels counts">{parts.map((p,i)=><span key={i}>
        {p.find(b=>b.f==="right")?.ids.length??0} correct</span>)}</div>
    </div>
  </div>;
}

export function FeedbackFlow({value,embedded=false}:{value:BenchmarkResult;embedded?:boolean}) {
  const { params }=useCloud();
  const [view,setView]=useState(params.get("view")==="cutoffs" ? "cutoffs" : "flow");
  const evidence = value.candidate?.feedback;
  const [active,setActive] = useState(-1);
  const [filter,setFilter] = useState("all");
  if(!evidence || !value.complete) return null;
  const data=value.trials.filter(t=>!t.baseline && t.rounds);
  if(!data.length || evidence.missing || data.some(t=>t.rounds?.length!==evidence.rounds.length)) {
    return <p className="cloud-pad quiet">Incomplete round evidence. Review the original test projects.</p>;
  }
  const selected=data[active];
  const first=selected?.rounds?.[0].correct;
  const select=(key:string)=>{
    setFilter(key);
    setActive(-1);
  };
  const change=(t:Trial)=>{
    const c=t.rounds?.[0].correct;
    return c===undefined ? "unknown" : c&&!t.pass ? "loss" : !c&&t.pass ? "gain" : "same";
  };
  const total=value.candidate!.attempts;
  const visible=(t:Trial)=>filter==="all" || (filter==="held"?t.state!=="completed":change(t)===filter);
  return <section className="iteration-flow" aria-label="Feedback outcomes">
    <div className="iteration-title">{value.cutoffs ? <div className="cut-tabs" role="group" aria-label="Test analysis">
      <SurfaceButton aria-pressed={view==="flow"} onClick={()=>setView("flow")}>Answer flow</SurfaceButton>
      <SurfaceButton aria-pressed={view==="cutoffs"} onClick={()=>setView("cutoffs")}>Review cutoffs</SurfaceButton>
    </div> : <h2>Answer flow</h2>}{embedded ?
      <CloudLink className="ref" href={"/evaluations?benchmark="+value.info.id+(view==="cutoffs"?"&view=cutoffs":"")}>Full test</CloudLink> :
      view!=="cutoffs" && <small>{value.info.cases} cases · {value.info.repetitions}× each</small>}</div>
    {view==="cutoffs" && value.cutoffs ? <CutoffComparison value={value}/> : <>
    <div className="iteration-stats">
      <div><small>Correct answers</small><strong>{evidence.firstCorrect} → {evidence.finalCorrect}<small> / {evidence.paired}</small></strong></div>
      <div><small>Gains / losses</small><strong>{evidence.gains} / {evidence.losses}</strong></div>
      <div><small>Limit reached</small><strong>{evidence.exhausted}</strong></div>
      <div><small>After round 1</small><strong>{cost(evidence.extraCostMicros)}</strong></div>
    </div>
    <div className="iteration-body">
      <Ribbons trials={data} focus={active}/>
      <div className="iteration-legend">{order.map(k=><span key={k}><i className={"state-"+k}/>{names[k]}</span>)}</div>
      <div className="iteration-filters">
        {([["all","All "+total],["gain","Gains "+evidence.gains],["loss","Losses "+evidence.losses],["held","No release "+value.candidate!.executionFailures]] as const)
          .map(([key,title])=><SurfaceButton key={key} aria-pressed={key===filter} onClick={()=>select(key)}>{title}</SurfaceButton>)}
      </div>
      <div className="iteration-trials">{!data.some(visible)&&<small role="status">No cases match this filter.</small>}{data.map((t,i)=>{
        if(!visible(t)) return null;
        const label=(t.index+1)+(value.info.repetitions>1?"."+t.repetition:"");
        const fate=t.state!=="completed"?"held":t.pass?"right":"wrong";
        return <SurfaceButton title={"Case "+label+" · "+names[fate]} aria-label={"Case "+label+" · "+names[fate]}
          className={"trial state-"+fate} key={t.slot} aria-pressed={active===i} onClick={()=>setActive(active===i?-1:i)}>{label}</SurfaceButton>;
      })}</div>
      {selected ? <div className="iteration-pick" aria-live="polite">
        <div><strong>Case {selected.index+1}{value.info.repetitions>1?" · "+selected.repetition:""}</strong>
          <small>{first===undefined?"No first result":first?"Initially correct":"Initial miss"} · {cost(selected.costMicros)}</small></div>
        <div className="iteration-steps">{selected.rounds!.map((r,i)=>r.state==="skipped"||r.state==="stopped"&&r.correct===undefined?null:<span key={i}>
          <small>Round {i+1}</small>{r.correct===undefined?"Unscored":r.correct?"Correct":"Wrong"} · {r.state}</span>)}</div>
        <div className="cloud-actions">{selected.project && <Jump href={"/projects/"+selected.project}>Open project</Jump>}
          <Action onClick={()=>setActive(-1)}>Clear</Action></div>
      </div> : <div className="iteration-hint">Select a case to follow its path. Wider bands carry more trials. Only released answers can earn credit.</div>}
      <details className="iteration-counts" open={!embedded}>
        <summary>Review accuracy by round</summary>
        <div className="cloud-table"><table aria-label="Feedback by round"><thead><tr><th>Round</th><th>Started</th><th>Graded</th><th>Accepted</th>
          <th>Wrong accepts</th><th>Correct sent back</th><th>Correct held</th><th>Spent</th></tr></thead>
          <tbody>{evidence.rounds.map(s=><tr key={s.round}><td>{s.round}</td><td>{s.started}</td><td>{s.graded}</td><td>{s.accepted}</td>
            <td>{s.wrongAccepted}</td><td>{s.goodRevised}</td><td>{s.correctHeld}</td><td>{cost(s.costMicros)}</td></tr>)}</tbody>
        </table></div>
        <p>First and final use the same {evidence.paired} trials with an initial answer. {total-evidence.paired} had none.
          A lost answer includes an initial success that never cleared review. Review outcomes are compared with the registered grader.
          Later rounds contain only cases that reached them.</p>
      </details>
    </div>
    </>}
  </section>;
}
