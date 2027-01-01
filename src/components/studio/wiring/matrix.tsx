import { SurfaceButton } from "@/components/ui/button";
import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import type {Proof} from "@/domain/studio/wiring/record";
import type {Candidate} from "@/domain/studio/wiring/study";
import type {Request} from "@/domain/studio/wiring/compile";
import {number} from "../context";
import {count,rank,unit,type Modify,type Pair} from "./format";

type Board={p:Proof;c?:Candidate;select:(c:Candidate)=>void;modify?:Modify;readOnly?:boolean};

function Matrix({p,c,pair,choose}:{p:Proof;c?:Candidate;pair:Pair;choose:(v:Pair)=>void}){
  const [row,col]=pair;
  const [show,set]=useState(false);
  return <>
    <div className="pg-line fw-key">
      <h3>{show?"Passing layouts":"Legal layouts"} per link</h3>
      <Action aria-pressed={show} onClick={()=>set(!show)}>{show?"Show legal":"Show passing"}</Action>
    </div>
    <div className="fw-frame" tabIndex={0} role="region" aria-label="Connection matrix">
      <table className="fw-grid" style={{minWidth:108+40*p.sources.length}}>
        <thead><tr><th scope="col">Inputs ↓<br/>Outputs →</th>
          {p.sources.map((s,j)=><th scope="col" key={s.path} data-here={j===col} title={s.path+" · "+s.name+" · "+unit(s)}>
            <span>{s.path.split(".")[0]}</span><small>{s.path.split(".")[1]}</small></th>)}</tr></thead>
        <tbody>{p.targets.map((t,i)=><tr key={t.path}>
          <th scope="row" data-here={i===row}><span>{t.path}</span><small>{unit(t)}</small></th>
          {p.sources.map((s,j)=>{
            const reason=p.constraints[i][j];
            const countAll=p.support[i][j];
            const v=show?p.candidates.filter(r=>r.assignment[i]===j&&r.status==="pass").length:countAll;
            const locked=p.request.lock.some(([a,b])=>a===i&&b===j);
            const content=reason==="unit"?"·":reason==="fixed"?"–":reason==="excluded"?"×":number(v,true);
            const name=s.path+" to "+t.path;
            const active=c?.assignment[i]===j;
            return <td key={s.path}>
              <SurfaceButton type="button" aria-label={name} data-v={reason??v} data-picked={!!active}
                aria-pressed={row===i&&col===j} onClick={()=>choose([i,j])}
                title={name+" · "+(reason??count(v)+(show?" passing":" legal"))+(locked?" · locked":"")}>
                {content}{locked&&<sup>*</sup>}
              </SurfaceButton>
            </td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
    <small>Filled cells show {c?rank(c):"no selection"}. {show?"Passes count tested layouts only.":"Counts include every legal layout."} * Locked · × Excluded</small>
  </>;
}

function Diagram({p,c,pair,choose}:{p:Proof;c:Candidate;pair:Pair;choose:(v:Pair)=>void}){
  const assignment=c.assignment;
  const n=Math.max(p.sources.length,p.targets.length),h=n*48;
  const center=(i:number)=>24+48*i;
  const path=(i:number,j:number)=>"M0 "+center(j)+" C42 "+center(j)+" 58 "+center(i)+" 100 "+center(i);
  const order=assignment.map((j,i)=>({i,j})).sort((x,y)=>Number(x.i===pair[0])-Number(y.i===pair[0]));
  return <>
    <div className="pg-line fw-key"><h3>Outputs</h3><small>{rank(c)} · {assignment.length} links</small><h3>Inputs</h3></div>
    <div className="fw-diagram">
      <div>{p.sources.map((s,j)=>{
        const links=order.filter(row=>row.j===j);
        const next=links[0]?.i;
        return <SurfaceButton type="button" key={s.path} aria-pressed={j===pair[1]} disabled={next===undefined}
          onClick={()=>choose([next,j])} title={s.address}>
          <span>{s.path}</span><small>{s.owner} · {unit(s)}</small></SurfaceButton>;
      })}</div>
      <svg viewBox={"0 0 100 "+h} aria-hidden preserveAspectRatio="none" height={h} width="100%">
        {order.map(({i,j})=><g key={i} data-wire={i===pair[0]} onClick={()=>choose([i,j])}>
          <path d={path(i,j)} className="fw-blank"/>
          <path d={path(i,j)} className="fw-path"/>
          <path d={"M93 "+(center(i)-3.5)+" L100 "+center(i)+" 93 "+(center(i)+3.5)+" Z"} fill="currentColor"/>
        </g>)}
      </svg>
      <div>{p.targets.map((t,i)=>
        <SurfaceButton type="button" key={t.path} aria-pressed={i===pair[0]} onClick={()=>choose([i,assignment[i]])} title={t.address}>
          <span>{t.path}</span><small>{t.owner} · {unit(t)}</small></SurfaceButton>)}</div>
    </div>
    <small>Choose an input to trace its signal. Repeated output selections cycle through shared links.</small>
  </>;
}

export function Inspect({p,c,select,modify,links,readOnly}:Board&{links:boolean}){
  const [pair,choose]=useState<Pair>([0,c?.assignment[0]??p.shortage?.sources[0]??0]);
  const [i,j]=pair,s=p.sources[j],t=p.targets[i],q=p.request;
  const total=p.support[i][j];
  const reached=p.candidates.filter(r=>r.assignment[i]===j);
  const success=reached.filter(r=>r.status==="pass");
  const constraint=p.constraints[i][j];
  const here=([a,b]:Pair)=>a===i&&b===j;
  const locked=q.lock.some(here),excluded=q.exclude.some(here);
  const label=constraint==="unit"?"Incompatible units":constraint==="fixed"?"Input locked elsewhere":excluded?"Excluded":
    locked?"Locked":!total?"No complete layout":total===p.summary.total?"Required by the rules":"Available";
  function pick(v:Partial<Request>){modify?.({...q,...v,start:undefined});}
  return <div className="st-block fw-inspect">
    {links&&c?<Diagram p={p} c={c} pair={pair} choose={choose}/>:<Matrix p={p} c={c} pair={pair} choose={choose}/>}
    <div className="fw-detail">
      <div className="pg-line"><h3>{s.path} → {t.path}</h3><span>{label}</span></div>
      <small>{s.name} · {unit(s)} → {t.name} · {unit(t)}</small>
      <div className="pg-line">
        <span data-testid="wire-support">{count(total)} legal · {reached.length} tested · {success.length} passed</span>
        {!readOnly&&!!reached.length&&reached[0]!==c&&<Action onClick={()=>select(reached[0])}>Inspect {rank(reached[0])}</Action>}
      </div>
      {modify&&constraint!=="unit"&&<div className="st-actions">
        {!excluded&&<Action aria-pressed={locked} onClick={()=>{
          const lock=q.lock.filter(([k])=>k!==i);
          if(!locked)lock.push([i,j]);
          pick({lock});
        }}>{locked?"Unlock":constraint==="fixed"?"Move lock":"Lock link"}</Action>}
        {!locked&&<Action aria-pressed={excluded} onClick={()=>{
          const exclude=q.exclude.filter(row=>!here(row));
          if(!excluded)exclude.push([i,j]);
          pick({exclude});
        }}>{excluded?"Allow link":"Exclude link"}</Action>}
        <Action aria-pressed={q.broadcast.includes(j)} onClick={()=>pick({
          broadcast:q.broadcast.includes(j)?q.broadcast.filter(s=>s!==j):[...q.broadcast,j]})}>
          {q.broadcast.includes(j)?"Limit to one":"Share output"}</Action>
      </div>}
      <details><summary>Trace to internal values</summary><p>{s.address} → {t.address}</p>
        <small>{q.scope||"Root"} · {q.broadcast.includes(j)?"Shared output":"One selected input per output"}</small>
      </details>
    </div>
  </div>;
}

export function Bottleneck({p}:{p:Proof}){
  if(!p.shortage)return null;
  const {targets,sources,missing}=p.shortage;
  return <div className="st-block" data-pg="warn" role="status">
    <h3>No complete layout · short by {missing}</h3>
    <p>{targets.map(i=>p.targets[i].path).join(", ")} {targets.length===1?"has":"have"} {sources.length?
      "only "+sources.map(j=>p.sources[j].path).join(", ")+" available.":"no compatible output."}</p>
    <small>One of the smallest groups that cannot be matched. Check locks, exclusions, units and output sharing.</small>
  </div>;
}
