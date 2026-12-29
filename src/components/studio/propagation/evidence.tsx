"use client";
import type {Proof} from "@/domain/studio/propagation/record";
import {Pages} from "../merge/shared";
import {position,show} from "./format";

export function Evidence({p,exact}:{p:Proof;exact:boolean}){
  const ok=p.mode==="response";
  return <>
    <div className="st-block">
      <h3>{ok?"Contraction certificate":p.signs?"Verified nondecay":"Comparison failed"}</h3>
      <p>{ok?"Replacing off-diagonal terms by their magnitudes gives M. The positive weights solve M w = −1. This proves a decay rate of at least "+
          show(p.decay,exact)+" per "+p.unit+" in the weighted maximum norm for unforced deviations.":
        p.signs?"Apply the listed signs to the direction. In these coordinates the rate is nonnegative and the initial direction is nonzero. An unforced deviation need not decay.":
          "The comparison network has a nondecaying direction. Opposing signs in the original equations can cancel. This result leaves their stability unresolved."}</p>
      {ok&&<p>For rate bounds b, the upper response solves M r = −b. The constant-load column uses the absolute entries of the signed inverse.
        {p.signs?" A sign change makes the comparison attainable.":" The two bounds may differ."}</p>}
      {ok&&p.clock&&<p>Transient check · Uniformization at {show(p.clock.rate,exact)} per {p.unit} with outward rounding.
        The search covers {show(p.clock.horizon,exact)} {p.unit}. Longer crossing estimates use the decay bound.</p>}
      <p>Assumptions · Affine equations with fixed settings and finite lag stages. Rate deviations start at elapsed time zero. Both trajectories start from the same state.
        Limits apply to state deviations. Changes to a setting may also shift the nominal trajectory.</p>
    </div>
    <div className="st-block">
      <Pages rows={p.coordinates} unit="proof rows" show={rows=>rows.map(({id:i})=>
        <div key={i} className="pg-forecast">
          <div><b>{position(p,i)}</b><small>Sign {p.signs?String(p.signs[i]):"unresolved"}</small></div>
          <div><small>Pivot</small>{show(p.pivots[i],exact)}</div>
          <div><small>{ok?"Weight":"Direction"}</small>{show(ok?p.env.states[i].weight:p.obstruction.state[i],exact)}</div>
          <div><small>{ok?"Added rate":"Initial rate"}</small>{show(ok?p.env.states[i].rate:p.obstruction.rate[i],exact)}</div>
        </div>)}/>
    </div>
    <div className="st-block st-list">
      <h3>Replay identifiers</h3>
      <small>System</small><code>{p.source}</code>
      <small>Evidence</small><code>{p.expected}</code>
      <p>Export includes the full model and proof. Reopening recomputes both before offering to change the draft. These identifiers describe the content. They do not establish authorship.</p>
    </div>
  </>;
}
