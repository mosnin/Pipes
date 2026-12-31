"use client";

import type {Index} from "@/domain/studio/repairs/model";
import type {Estimate,RateStudy} from "@/domain/studio/repairs/rates/review";
import {SurfaceButton} from "@/components/ui/button";
import {amount} from "../plot";

const finding={higher:"Higher",lower:"Lower",compatible:"In range",unobserved:"No time"};
const reason={unobserved:"no exposure","no events":"zero exits",range:"outside the model range"};
export const score={baseline:"Original fits better",candidate:"Draft fits better",same:"Equal score",
  unchanged:"No rate changes",incomplete:"Incomplete check",unobserved:"No exposure",
  "baseline impossible":"Original ruled out","both impossible":"Both ruled out"};
export const gain=(n:number|null)=>n===null?"—":(n>0?"+":"")+amount(n);
const rate=(n:number|null)=>n===null?"—":n===0?"0":Number(n.toPrecision(4)).toString();
export const modes=["Failures","Repairs","Later period","History","Files"] as const;
export type Mode=typeof modes[number];

export function RateTable({model,study,repairs,focus,pick}:{
  model:Index;study:RateStudy;repairs:boolean;focus:number;pick:(i:number)=>void;
}){
  const key=repairs?"repairs":"failures";
  const rows=study.groups.map(g=>g[key]);
  const ceiling=Math.max(...rows.map(c=>Math.max(c.baseline,c.high??0)),1e-12);
  const row=rows[focus],group=study.groups[focus];
  const xx=(v:number)=>v/ceiling*100;
  const describe=(v:Estimate)=>v.high===null?"No exposure":rate(v.low)+" – "+rate(v.high);
  return <div className="fcr-pair">
    <div className="frr-padded fcr-table">
      <div className="frr-line">
        <h3>{repairs?"Repairs per active hour":"Failures per operating hour"}</h3>
        <div className="fcr-hint"><span>Original</span><span>Estimate</span></div>
      </div>
      <div className="fcr-line fcr-cols"><span>Group</span><span>Original</span><span>Estimate</span>
        <span>Range · {study.summary.coverage*100}%</span><span>Finding</span></div>
      {rows.map((c,i)=><SurfaceButton key={i} surface="repairRate" data-clock={i}
        aria-label={"Inspect "+model.groups[i].name} aria-pressed={focus===i} onClick={()=>pick(i)}>
        <span>{model.groups[i].name}</span>
        <span>{rate(c.baseline)}</span>
        <span>{rate(c.rate)}</span>
        <span className="fcr-band" title={describe(c)}>
          <svg viewBox="0 0 100 20" preserveAspectRatio="none" role="img" aria-label={describe(c)}
            data-scale={ceiling}>
            <line x1={0} x2={100} y1={10} y2={10}/>
            {c.high!==null&&<line data-interval="" x1={xx(c.low)} x2={xx(c.high)} y1={10} y2={10}/>}
          </svg>
          <i aria-hidden style={{left:xx(c.baseline)+"%"}}/>
          {c.rate!==null&&<b aria-hidden style={{left:xx(c.rate)+"%"}}/>}
        </span>
        <span data-finding={c.finding}>{finding[c.finding]}</span>
      </SurfaceButton>)}
      <small>Shared scale from 0 to {rate(ceiling)}/h. Select a row for times, counts and the interval.</small>
    </div>
    <section className="frr-pane fcr-detail" aria-label="Selected estimate">
      <h3>{model.groups[focus].name} · {repairs?"Repairs":"Failures"}</h3>
      <dl>
        <dt>Independent causes</dt><dd>{group.members}</dd>
        <dt>Observed {key}</dt><dd>{row.n}</dd>
        <dt>{repairs?"Active repair":"Operating"} hours</dt><dd>{amount(row.hours)}</dd>
        <dt>Waiting hours</dt><dd>{amount(group.waiting)}</dd>
        <dt>Unknown hours</dt><dd>{amount(group.unknown)}</dd>
        <dt>Interval per hour</dt><dd>{describe(row)}</dd>
        <dt>Proposed rate</dt><dd>{rate(row.candidate)}/h</dd>
        <dt>Later score gain</dt><dd>{gain(row.gain)}</dd>
      </dl>
      {row.keep&&<p>Original kept · {reason[row.keep]}.</p>}
      <p>{repairs?"Time waiting for a crew does not count as active work.":"Each cause contributes time only while it is known to be working."} A shared cause counts once.</p>
    </section>
  </div>;
}

export function Validation({study,index}:{study:RateStudy;index:Index}){
  const {summary:s}=study;
  return <div className="frr-padded fcr-test">
    <h3>{score[s.validation]} · {gain(s.gain)} nats</h3>
    <p>Positive gains favor the proposed rates. A score compares the likelihood of events and exposed time in the later period. Each rate was fitted using only the first period.</p>
    <div className="fcr-split fcr-cols"><span>Group</span><span>Failures</span><span>Gain</span><span>Repairs</span><span>Gain</span></div>
    {study.groups.map(({failures:f,repairs:r},i)=>
      <div key={i} className="fcr-split" data-check={i}>
        <strong>{index.groups[i].name}</strong>
        <span>{f.later}<em>{amount(f.heldHours)} h</em></span><span>{gain(f.gain)}</span>
        <span>{r.later}<em>{amount(r.heldHours)} h</em></span><span>{gain(r.gain)}</span>
      </div>)}
    <small>Exposure covers operating hours for failures and active hours for repairs. Each count is paired with its hours at risk. A dash means no finite comparison was available.</small>
    <p>Use the check once. If you revise assumptions using these readings, reserve a new period before comparing another design.</p>
  </div>;
}
