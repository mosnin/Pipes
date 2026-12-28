"use client";
import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import type {Report} from "@/domain/studio/switching/assess";
import type {Box} from "@/domain/studio/switching/interval";
import {Menu} from "../controls";
import {fmt} from "./display";

const scale=2**112;
const lower=(q:Box)=>Number(q.lo)/scale;
const value=(q:Box)=>(Number(q.lo)+Number(q.hi))/(2*scale);
function Interval({v,name}:{v:Box;name:string}){
  return <details className="swt-proof"><summary>{name} · {fmt(value(v),10)}</summary>
    <p>Lower numerator</p><code>{String(v.lo)}</code>
    <p>Upper numerator</p><code>{String(v.hi)}</code>
    <p>Both endpoints use a denominator of 2¹¹².</p></details>;
}
function Values({caption,matrix}:{caption:string;matrix:string[][]}){
  return <div className="swt-values" role="region" tabIndex={0} aria-label={caption}>
    <table><caption>{caption}</caption>
      <thead><tr><th scope="col">Row</th>{matrix.map((_,i)=><th key={i} scope="col">{i+1}</th>)}</tr></thead>
      <tbody>{matrix.map((row,i)=><tr key={i}><th scope="row">{i+1}</th>
        {row.map((v,j)=><td key={j}>{v==="0"?"·":v}</td>)}</tr>)}</tbody>
    </table></div>;
}
export function Evidence({r}:{r:Report}){
  const [index,pick]=useState("0");
  const [guard,view]=useState(false);
  const i=Number(index);
  const m=r.modes[i],energy=r.energy??(guard?r.floor?.energy:undefined);
  const w=guard?r.floor?.failed?.witness:r.witness;
  const b=w?.bound;
  const slot=energy?.kind==="common"?0:i;
  const edges=r.plan.modes.flatMap((q,k)=>q.next.map(id=>({from:k,to:r.modes.find(m=>m.id===id)!.name})));
  const asText=(matrix:Box[][])=>matrix.map(row=>row.map(v=>fmt(value(v),7)));
  return <div className="swt-inspect">
    <section className="swt-left">
      <div className="st-strip"><h3>Model</h3><small>{r.states.length} states</small></div>
      <div className="fb-fields"><Menu label="Regime" value={index} choose={pick} options={r.modes.map((v,j)=>({value:String(j),label:v.name}))}/></div>
      <div className="iv-cell"><span>Growing / axis / decay</span><strong>{m.counts.growing} / {m.counts.axis} / {m.counts.decaying}</strong></div>
      <div className="iv-cell"><span>Characteristic scale</span><strong>{m.counts.scale}</strong></div>
      <p className="iv-note">Coefficients in descending powers<br/>{m.counts.polynomial.join(", ")}</p>
      <div className="st-strip"><h3>State order</h3></div>
      {r.states.map((s,k)=><div className="iv-cell" key={s.path}><span>{k+1} · {s.path}</span><strong>{s.unit}</strong></div>)}
      <div className="st-strip"><h3>Checks</h3></div>
      <div className="iv-cell"><span>Cycles tested</span><strong>{r.checked}</strong></div>
      <div className="iv-cell"><span>Search iterations</span><strong>{r.iterations}</strong></div>
      {r.limited&&<p className="iv-warning">Search limited. Only completed certificates support a conclusion.</p>}
    </section>
    <section className="iv-side">
      {r.floor&&<div className="st-strip"><h3>{guard?"Proposed floor":"Current policy"}</h3>
        <Action aria-pressed={guard} onClick={()=>view(!guard)}>{guard?"Current proof":"Floor proof"}</Action></div>}
      {w&&b&&!guard&&<>
        <div className="st-strip"><h3>Growing cycle</h3><small>One complete repeat</small></div>
        <ol className="swt-word">{w.schedule.map((l,j)=><li key={j}><small>{j+1}</small><strong>{r.modes[l.mode].name}</strong><span>{l.duration} {r.unit}</span></li>)}</ol>
        <p className="iv-note">{b.kind==="trace"?"The magnitude of the trace of the period matrix to power "+b.power+" exceeds the state count.":
          "The determinant is strictly negative at a multiplier of one. A real eigenvalue is "+(b.kind==="negative"?"below −1.":"above 1.")}
          {" "}The growing factor exceeds {b.lower}. {b.kind!=="trace"&&b.upper?"The same root has magnitude below "+b.upper+".":""}</p>
        {b.kind!=="trace"&&<Interval name={b.kind==="negative"?"det(I + M)":"det(I − M)"} v={b.atOne}/>}
        <Interval name={b.kind==="trace"?"Trace bound":"Lower test"} v={b.proof}/>
        {b.kind!=="trace"&&b.other&&<Interval name="Upper test" v={b.other}/>}
        <Values caption="Period matrix M" matrix={asText(w.p)}/>
      </>}
      {energy&&<>
        <div className="st-strip"><h3>{energy.kind==="common"?"Common energy":"Energy by regime"}</h3><small>All pivots positive</small></div>
        <p className="iv-note">For state difference y, the energy yᵀ P y is positive away from zero and decreases within each regime.
          {energy.kind==="common"?" The same energy works for any convex mixture of the listed rate matrices.":" At each minimum hold, the destination energy is below the starting energy. Remaining longer in the outgoing regime preserves this bound."}</p>
        <Values caption={"Energy matrix P · "+m.name} matrix={asText(energy.forms[slot])}/>
        <Interval v={energy.base[slot].reduce((a,b)=>a.lo<b.lo?a:b)} name="Smallest energy pivot"/>
        <Interval v={energy.decrease[i].reduce((a,b)=>a.lo<b.lo?a:b)} name="Smallest decrease pivot"/>
        {energy.switches.map((vs,k)=>edges[k].from!==i?null:
          <Interval key={k} name={"To "+edges[k].to+" · smallest pivot"} v={vs.reduce((a,b)=>lower(a)<lower(b)?a:b)}/>)}
      </>}
      {!energy&&!w&&<p className="iv-note">{r.fixed>=0?"The regime "+r.modes[r.fixed].name+" can persist forever and fails strict decay.":"No strict proof or growing cycle was found. Review the matrices or test new assumptions."}</p>}
      <Values caption={"Rate matrix · "+m.name} matrix={m.matrix.map(row=>row.map(String))}/>
      <p className="iv-note">Each row gives a derivative. {r.commonOrigin?"All offsets vanish.":"Offsets may differ between regimes. Compare matched disturbances separately from absolute levels."}
        {" "}No clock changes, impulses or state resets. Matrices from interval calculations use rounded centers. Export the certificate for exact inputs and directed bounds.</p>
    </section>
  </div>;
}
