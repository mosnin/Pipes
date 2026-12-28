"use client";
import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import type {Q} from "@/domain/studio/invariance/fraction";
import type {Analysis,Plan} from "@/domain/studio/stability/solve";
import {fraction} from "../invariance/display";
import {fmt,fullTitle,Meter,status} from "./chart";
type Props={s:Analysis;busy:boolean;solve:(p:Plan)=>void;exact:boolean};

export function TestSetting({s,busy,solve,exact}:Props){
  const [input,set]=useState(String(s.setting?.approx()??""));
  const q=s.plan.sweep,range=s.range;
  if(!q||!range||!s.setting)return null;
  const k=s.setting.approx();
  const valid=!!input.trim()&&Number.isFinite(Number(input));
  const trial=Number(input);
  const wide=q.hi-q.lo;
  const pct=(x:number)=>Math.max(0,Math.min(100,100*((x-q.lo)/wide)))+"%";
  const test=()=>{if(valid&&!busy)solve({...s.plan,settings:{...s.plan.settings,[q.path]:trial}});};
  return <section className="fb-control">
    <div className="st-strip"><h3>{q.path==="gain"?"Gain":q.path}</h3><small>Tested · {fraction(s.setting,exact)}</small></div>
    <div className="fb-knob">
      <div className="fb-band" aria-label="Tested setting range">
        {range.bands.map(b=>{
          const l=b.left<0?q.lo:range.roots[b.left].hi.approx();
          const r=b.right===range.roots.length?q.hi:range.roots[b.right].lo.approx();
          return <i key={b.left} style={{left:pct(l),width:pct(q.lo+(r-l))}} data-status={b.growing?"Growth":"Decay"}/>;
        })}
        {range.roots.map((root,i)=><b key={i} style={{left:pct(root.lo.approx())}}/>)}
        {k>=q.lo&&k<=q.hi&&<em style={{left:pct(k)}}/>}
      </div>
      <Input type="range" aria-label="Proposed setting" min={q.lo} max={q.hi} step={(q.hi-q.lo)/200||"any"}
        value={valid?Math.min(q.hi,Math.max(q.lo,trial)):q.lo} onChange={e=>set(e.target.value)}/>
      <div className="fb-ticks"><span>{q.lo}</span><span>{q.hi}</span></div>
      <form onSubmit={e=>{e.preventDefault();test();}}>
        <Input type="number" step="any" disabled={busy} value={input} aria-label="Test value" density="compact" onChange={e=>set(e.target.value)}/>
        <Action primary disabled={busy||!valid||k===trial} type="submit">Test value</Action>
      </form>
      {valid&&(trial<q.lo||trial>q.hi)&&<small>Outside the range. This tests a single value.</small>}
    </div>
  </section>;
}
export function RangeTable(props:Props){
  const {s,solve,exact,busy}=props,g=s.range,path=s.plan.sweep?.path;
  if(!g||!path)return <p className="iv-note">Choose a setting and two limits in Plan.</p>;
  const show=(q:Q)=>fraction(q,exact);
  const root=(r:{lo:Q;hi:Q})=>r.lo.cmp(r.hi)===0?show(r.lo):exact?show(r.lo)+" … "+show(r.hi):"≈"+Number(r.lo.approx().toPrecision(10));
  function check(q:Q){
    solve({...s.plan,settings:{...s.plan.settings,[path!]:q.approx()}});
  }
  return <div className="fb-layout">
    <div><TestSetting {...props}/>
      <div className="st-strip"><h3>Root boundaries</h3><small>{g.roots.length}</small></div>
      {g.roots.map((q,i)=><div className="iv-cell" key={i}><span>{root(q)}</span>
        {q.lo.cmp(q.hi)===0?<Action disabled={busy} onClick={()=>check(q.lo)}>Test decimal</Action>:<small>Open bracket</small>}</div>)}
      <p className="iv-note">Exclude the roots from all decay intervals. A bracket contains one exact root. Check fractions for both limits. Testing a displayed value checks its decimal representation again.</p>
    </div>
    <div className="iv-side">
      <div className="st-strip"><h3>Setting intervals</h3><small>{g.bands.length} tested</small></div>
      {g.obstructed&&<p className="iv-warning">At least one group has a zero final Hurwitz determinant throughout. No setting in this range provides strict decay.</p>}
      {g.bands.map((b,i)=>{
        const l=b.left<0?"["+show(g.lower):"("+root(g.roots[b.left]);
        const r=b.right===g.roots.length?show(g.upper)+"]":root(g.roots[b.right])+")";
        return <div className="fb-interval" key={i} data-state-name={status(b)}>
          <span><strong>{l+", "+r}</strong><small>Test point · {show(b.point)}</small></span>
          <span><span>{status(b)}</span><Meter q={b}/></span>
          <Action disabled={busy} onClick={()=>check(b.point)}>Test {fmt(b.point.approx())}</Action>
        </div>;
      })}
      <p className="iv-note">A square bracket includes the endpoint. Round brackets exclude it. The calculation tests every open interval between determinant roots. A root may sit between two growing intervals.</p>
      <div className="st-strip"><h3>Calculation</h3><small>Ascending powers of t</small></div>
      <p className="iv-note">The setting moves from {show(g.lower)} to {show(g.upper)} as t goes from 0 to 1. Each factor comes from one group that can feed back anywhere in the range.</p>
      {g.factors.map((f,i)=><div className="iv-cell" key={i}><span>Group {i+1}<small>Degree at most {f.degree}</small></span>
        <strong>{f.coefficients.join(", ")||"0"}</strong></div>)}
    </div>
  </div>;
}
export function Subsets({s,solve,busy,exact}:Props){
  const [minimal,select]=useState(false);
  const [row,watch]=useState(s.ids[0]);
  const groups=s.groups.filter(g=>g.ids.some(i=>s.ids.includes(i)));
  const chosen=(q:string[])=>groups.length===q.length&&groups.every(t=>q.includes(t.path));
  const keep=(paths:string[])=>solve({...s.plan,keep:paths.length===s.groups.length?undefined:paths});
  return <div className="fb-layout">
    <div>
      <div className="st-strip"><h3>Active groups</h3>
        <Action disabled={busy||!s.plan.keep} onClick={()=>keep(s.groups.map(g=>g.path))}>All</Action>
      </div>
      {s.groups.map(g=><label className="fb-choice" key={g.path}>
        <Input type="checkbox" density="compact" disabled={busy||(groups.length===1&&groups.includes(g))} checked={groups.includes(g)}
          onChange={e=>keep(e.target.checked?[...groups.map(t=>t.path),g.path]:groups.filter(t=>t!==g).map(t=>t.path))}/>
        <span>{g.name}<small>{g.path}</small></span></label>)}
      <div className="st-strip"><h3>Combinations</h3>
        {s.exhaustive&&<Action aria-pressed={minimal} onClick={()=>select(!minimal)}>{minimal?"Show all":"Minimal only"}</Action>}</div>
      {s.exhaustive?s.subsets.filter(q=>!minimal||q.minimal).map(q=><SurfaceButton key={q.mask} surface="studioSubsystem" data-state-name={status(q)}
        aria-pressed={chosen(q.paths)} onClick={()=>keep(q.paths)} disabled={busy}>
        <span>{q.paths.map(p=>s.groups.find(x=>x.path===p)?.name).join(" + ")}{q.minimal&&<small>Every member required</small>}</span>
        <span><span>{status(q)}</span><Meter q={q}/></span></SurfaceButton>):
        <p className="iv-note">Above six groups, select combinations manually. No minimum is inferred.</p>}
      <p className="iv-note">A minimal set has no smaller nonempty subset with growth or axis modes at this boundary. Adding a component can also restore decay.</p>
    </div>
    <div className="iv-side">
      <div className="st-strip"><h3>State couplings</h3><small>Source column → rate row</small></div>
      <div className="fb-matrix" role="region" tabIndex={0} aria-label="Coupling matrix">
        <table><thead><tr><th>Target</th>{s.ids.map((j,k)=><th key={j} title={fullTitle(s,j)}>{k+1}</th>)}</tr></thead>
          <tbody>{s.ids.map((i,k)=><tr key={i} data-current={i===row}><th><Action aria-label={"Inspect "+s.coordinates[i].path}
            onClick={()=>watch(i)}>{k+1} · {fullTitle(s,i)}</Action></th>
            {s.ids.map(j=><td key={j} data-sign={Math.sign(s.matrix[i][j].approx())}
              title={s.coordinates[j].path+" → "+s.coordinates[i].path+" · "+s.matrix[i][j].toString()}>
              {s.matrix[i][j].n?fraction(s.matrix[i][j],exact):"·"}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <div className="st-strip"><h3>{s.coordinates[row].path}</h3><small>Per {s.unit}</small></div>
      {s.ids.filter(j=>s.matrix[row][j].n).map(j=><div key={j} className="iv-cell">
        <span>{fullTitle(s,j)}<small>{s.coordinates[j].path}</small></span><strong>{fraction(s.matrix[row][j],exact)}</strong></div>)}
      <p className="iv-note">A coefficient is the change in this rate for a one-unit deviation at its source. The matrix resolves ports and includes finite delay states.</p>
    </div>
  </div>;
}
