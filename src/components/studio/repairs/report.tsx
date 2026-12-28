"use client";

import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import type {Study,Trace} from "@/domain/studio/repairs/forecast";
import {amount,pct,Plot,time} from "./plot";

export function Summary({r}:{r:Study}){
  const x=r.index,{final:f}=r.primary;
  return <div className="frr-facts">
    <div><small>Expected downtime</small><strong data-fact="minutes">{amount(f.minutes)} min</strong></div>
    <div><small>{x.down[x.initial]?"Any recovery":"Any outage"}</small><strong data-fact="first">{pct(f.first)}</strong></div>
    <div><small>Down at end</small><strong data-fact="down">{pct(f.down)}</strong></div>
    <div><small>Saved vs best fixed</small><strong data-fact="saved">{amount(r.minutesSaved)} min</strong></div>
  </div>;
}

export function Overview({r,at,select,inspect}:{r:Study;at:number;select:(n:number)=>void;inspect:(s:number)=>void}){
  const {index:x,primary:a}=r;
  const [chosen,pick]=useState(r.best.id);
  const rule=r.fixed.find(t=>t.id===chosen)??r.best;
  const step=Math.min(at,x.model.reviews-1);
  const p=a.populations[step],likely=p.reduce((i,m,s)=>m>p[i]?s:i,0);
  const top=x.model.limitMinutes,order=r.fixed.slice().sort((a,b)=>a.final.minutes-b.final.minutes);
  const worst=Math.max(1e-12,...r.fixed.map(t=>t.final.minutes));
  const names=new Map(x.groups.map(g=>[g.id,g.name]));
  function fixed(row:Trace){
    const minutes=row.final.minutes;
    return <SurfaceButton key={row.id} className="frr-score" aria-pressed={row===rule}
      onClick={()=>pick(row.id)} data-name={row.id}>
      <span>{row.name}</span><span>{amount(minutes)} min</span>
      <i aria-hidden><i style={{width:100*minutes/worst+"%"}}/></i>
    </SurfaceButton>;
  }
  return <>
    <div className="frr-two">
      <Plot r={r} rule={rule} at={at} setAt={select}/>
      <section className="frr-pane" aria-label="Fixed priorities">
        <h3>Fixed priorities</h3>
        <div className="frr-scores">{order.map(fixed)}</div>
        <p>{x.policies.find(t=>t.id===rule.id)!.priority.map(k=>names.get(k)).join(" → ")}</p>
        <div className="frr-rule">
          <strong data-limit={r.status}>{top===undefined?"No downtime limit":
            (r.status==="within"?"Within ":r.status==="over"?"Over ":"Close to ")+amount(top)+" min with reviews"}</strong>
          <p>{top===undefined?"Compare plans on the same horizon.":r.fixedStatus==="within"?
            "The best fixed rule meets the limit too.":r.fixedStatus==="over"?"Every fixed rule exceeds this target.":"The best fixed rule is close to the limit."} The target applies to the mean.</p>
        </div>
      </section>
    </div>
    <div className="frr-padded frr-line">
      <div><h3>Review {step+1} · {time(step*x.dt)}</h3>
        <p>Most likely at this review · State {likely} · {pct(p[likely])}</p></div>
      <Action onClick={()=>inspect(likely)}>Inspect this decision</Action>
    </div>
    <div className="frr-facts">
      <div><small>Busy crews</small><strong>{amount(a.final.busy)} crew-h</strong></div>
      <div><small>Queue</small><strong>{amount(a.final.waiting)} part-h</strong></div>
      <div><small>Expected outages</small><strong>{amount(a.final.losses)}</strong></div>
      <div><small>Expected restores</small><strong>{amount(a.final.restores)}</strong></div>
    </div>
    <div className="frr-padded"><p>First {x.down[x.initial]?"recovery":"outage"} or end of study, whichever comes first, averages {amount(a.untilMinutes)} minutes. Counts include repeat events and exclude the initial condition.</p></div>
  </>;
}

export function Ledger({r,digest}:{r:Study;digest:string}){
  const {index:x,primary:p,checks:c}=r;
  return <div className="frr-two">
    <section className="frr-pane">
      <h3>Expected activity over {time(x.model.hours)}</h3>
      <div className="frr-ledger">
        <div><span>Group</span><span>Failures</span><span>Repairs</span><span>Left</span></div>
        {x.groups.map((g,i)=><div key={g.id}>
          <span>{g.name}</span><span>{amount(p.faults[i])}</span><span>{amount(p.repairs[i])}</span>
          <span>{amount(Math.max(0,g.failed+p.faults[i]-p.repairs[i]))}</span>
        </div>)}
      </div>
      <p>Left is the expected number of faults at the end, including unresolved starting faults.</p>
    </section>
    <section className="frr-pane">
      <h3>Calculation checks</h3>
      <dl>
        <dt>Independent causes</dt><dd>{x.causes}</dd>
        <dt>Shared causes</dt><dd>{x.shared.length}</dd>
        <dt>Configurations</dt><dd>{x.raw}</dd>
        <dt>Count states</dt><dd>{x.states}</dd>
        <dt>Decisions</dt><dd>{x.states*x.model.reviews}</dd>
        <dt>Crew checks</dt><dd>{r.roster.checked} · {r.roster.engine==="pion-wasm"?"Pion":"TypeScript"}</dd>
        <dt>Uniform clock</dt><dd>{amount(c.rate,4)}/h</dd>
        <dt>Poisson terms</dt><dd>{c.terms}</dd>
        <dt>Truncation bound</dt><dd>{c.tailMinutes.toExponential(2)} min</dd>
        <dt>Largest residual</dt><dd>{c.balanceError.toExponential(2)}</dd>
      </dl>
      <p>Forward totals check mass, first events, inventory, availability and the backward estimate. The tail bound covers omitted clock terms. Roundoff and model uncertainty are separate.</p>
      <div><small>Policy digest</small><code>{digest}</code></div>
    </section>
  </div>;
}
