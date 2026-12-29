"use client";
import {useState,useRef} from "react";
import type {Proof} from "@/domain/studio/reach/record";
import {Input} from "@/components/ui/input";
import {Action} from "@/components/cloud/ui";
import {useSize} from "../context";
import {Pages} from "../merge/shared";
import {human,num} from "../propagation/format";
import {at,format} from "./format";

type Props={p:Proof;exact:boolean};
type Point={tick:number;low:string;high:string};

function margin(v:string,base:string){
  const [x,y=1n]=v.split("/").map(BigInt),[a,b=1n]=base.split("/").map(BigInt);
  const n=x*b-y*a,d=y*b;
  // Subtract exactly before converting the difference for the plot.
  return Number(n)/Number(d);
}

function Track({p,exact,envelope}:{p:Proof;exact:boolean;envelope:boolean}){
  const ref=useRef<HTMLDivElement>(null),{w}=useSize(ref);
  const items:Point[]=envelope?p.samples.map(s=>({tick:s.tick,low:s.lo,high:s.high})):p.path.path;
  const {target}=p.grid,r=p.states[target];
  const unit=p.coordinates[target].unit;
  const limit=r.limit?num(r.limit):undefined;
  const cross=r.limit?items.findIndex(s=>margin(s.low,r.limit!)>0):-1;
  const [zoom,focus]=useState(false);
  const [index,seek]=useState(items.length-1);
  const lo=zoom?Math.max(cross-2,0):0;
  const hi=zoom?Math.min(cross+3,items.length-1):items.length-1;
  const section=items.slice(lo,hi+1);
  const current=Math.max(lo,Math.min(hi,index));
  const point=items[current],first=items[lo].tick,last=items[hi].tick;
  const width=Math.max(w,172),left=width<320?50:69,right=width-10,top=12,bottom=164;
  const x=(t:number)=>left+(right-left)*(t-first)/(last-first);
  const measure=(s:string)=>zoom?margin(s,r.limit!):num(s);
  const values=section.flatMap(q=>[measure(q.low),measure(q.high)]);
  const caps=envelope?p.samples.slice(lo,hi+1).map(s=>measure(s.ceiling)):[];
  const min=Math.min(0,...values,...caps),max=Math.max(0,...values,...caps),size=Math.max(max,-min);
  if(!Number.isFinite(size)||items.some(q=>[q.low,q.high].some(s=>s!=="0"&&!num(s))))return <p>Use the exact values. The response is outside the plot range.</p>;
  const threshold=zoom?0:limit;
  const visible=threshold!==undefined&&Number.isFinite(threshold)&&(size===0||threshold<=1.6*size);
  const ceiling=Math.max(max,visible?threshold:0),floor=visible&&min<-.65*threshold?Math.min(min,-threshold):min;
  const y=(v:number)=>bottom-(v-floor)/(ceiling-floor||1)*(bottom-top);
  const actual=(s:Point)=>envelope?measure(s.low):(measure(s.low)+measure(s.high))/2;
  const line=(select:(q:Point,n:number)=>number)=>section.map((s,i)=>x(s.tick)+","+y(select(s,i))).join(" ");
  const ticks=width<415?[0,.5,1]:[0,.25,.5,.75,1];
  const selected=at(p,point.tick)+" "+p.unit;
  const changes=p.path.steps.slice(1).filter(s=>s.begin>first&&s.begin<last);
  const high=format(point.high,exact),low=format(point.low,exact);
  const display=high===low?high:[low,high].join(" – ");
  const legend=envelope?"Varying and constant input bounds":"Replay of signed inputs";
  const tick=(v:number)=>human(v,width<320?2:4);
  const labels=[ceiling,...(floor<0&&ceiling>0?[0]:[]),floor].filter((v,i,all)=>
    !i||y(v)-y(all[i-1])>=16);
  const band=!envelope?"":section.map((q,i)=>x(q.tick)+","+y(caps[i])).join(" ");
  const excess=zoom?human(measure(point.low),6):undefined;
  const single=!envelope&&!zoom&&p.states.filter(v=>p.path.steps.some(s=>s.signs[v.i]!=="0"));
  const source=single&&single.length===1&&p.path.steps.length<128?single[0]:undefined;
  const track=(sign:string)=>sign==="+"?217:sign==="-"?246:231.5;
  return <div className="pg-plot lh-track" ref={ref}>
    <div className="pg-line">
      <h3>{zoom?"Above or below limit":envelope?"Peak through time":"Response over time"}</h3>
      {cross>=0&&<Action aria-pressed={zoom} onClick={()=>{seek(zoom?items.length-1:cross);focus(!zoom);}}>
        {zoom?"Full view":"Near limit"}</Action>}
    </div>
    <div className="pg-line lh-read">
      <span>{selected} · <b>{display}</b> {unit}</span>
      {excess&&<span>From limit <b data-pg={measure(point.low)>0?"warn":undefined}>{measure(point.low)>0?"+":""}{excess}</b> {unit}</span>}
    </div>
    <svg viewBox={"0 0 "+width+" "+(source?259:201)} role="img" aria-label={legend+" for "+p.coordinates[target].path+(zoom?" relative to limit":"")}>
      {ticks.map(t=>{
        const pos=first+(last-first)*t;
        return <g key={t}><line x1={x(pos)} x2={x(pos)} y1={top} y2={bottom}/>
          <text x={x(pos)} y="187" textAnchor={t===0?"start":t===1?"end":"middle"}>
            {human(pos*num(p.step),zoom?6:4)}</text>
        </g>;
      })}
      {labels.map(v=><g key={v}>
        <line x1={left} x2={right} y1={y(v)} y2={y(v)}/>
        <text x={left-7} y={y(v)+4} textAnchor="end">{tick(v)}</text>
      </g>)}
      {visible&&(threshold&&floor<=-threshold?[threshold,-threshold]:[threshold]).map(v=>
        <line key={v} className="pg-limit" x1={left} x2={right} y1={y(v)} y2={y(v)} strokeDasharray="5 4"/>)}
      {envelope?<g>
        <polygon fill="var(--info-text)" opacity=".25"
          points={line(q=>measure(q.high))+" "+line(q=>measure(q.low)).split(" ").reverse().join(" ")}/>
        <polyline fill="none" stroke="var(--text-secondary)" strokeDasharray="4 3" strokeWidth="1.5" points={band}/>
      </g>:changes.length<=48&&changes.map(s=><line key={s.begin} className="lh-switch" x1={x(s.begin)} x2={x(s.begin)}
        y1={top} y2={source?246:bottom} strokeDasharray="2 3"/>)}
      <polyline fill="none" stroke="var(--info-text)" strokeWidth="2" points={line(actual)}/>
      {source&&<g>
        <text x={left-7} y="220" textAnchor="end">+{tick(num(source.rate))}</text>
        <text x={left-7} y="249" textAnchor="end">−{tick(num(source.rate))}</text>
        <line x1={left} x2={right} y1="231.5" y2="231.5"/>
        <polyline data-channel={source.i} fill="none" stroke="var(--text-secondary)" strokeWidth="1.7"
          points={p.path.steps.map(s=>[s.begin,s.end].map(t=>x(t)+","+track(s.signs[source.i])).join(" ")).join(" ")}/>
      </g>}
      <line x1={x(point.tick)} x2={x(point.tick)} y1={top} y2={source?246:bottom} className="pg-at"/>
      <circle cx={x(point.tick)} cy={y(actual(point))} r="3.5" fill="var(--info-text)"/>
    </svg>
    <Input density="compact" type="range" min={lo} max={hi} step={1} value={current}
      onChange={e=>seek(Number(e.currentTarget.value))} aria-label={envelope?"Time through horizon":"Replay time"} aria-valuetext={selected+" · "+display+" "+unit}/>
    <div className="lh-key">
      <small><i/>{envelope?"Varying lower bound":"Replayed deviation"}</small>
      {envelope&&<small><i className="lh-dash"/>Constant upper bound · {format(p.samples[current].ceiling,exact)}</small>}
      {source&&<small><i className="lh-rate"/>{p.coordinates[source.i].path} · {p.coordinates[source.i].unit} / {p.unit}</small>}
      {!envelope&&changes.length>0&&changes.length<=48&&<small><i className="lh-changes"/>Input change</small>}
      {limit!==undefined&&<small><i className="lh-threshold"/>Limit {format(r.limit,exact)} {unit}{!visible&&" · off scale"}</small>}
    </div>
    <small>{zoom?"Zero marks the limit. Positive values exceed it. Sample times in "+p.unit+".":
      envelope?"The shaded band encloses the varying peak at each sample.":"Lines connect samples of one feasible input. The path between samples can curve."}</small>
  </div>;
}

export function ReplayChart(props:Props){return <Track {...props} envelope={false}/>;}
export function BoundChart(props:Props){return <Track {...props} envelope/>;}

export function Schedule({p,exact}:{p:Proof;exact:boolean}){
  const [all,more]=useState(false);
  const steps=p.path.steps;
  const inputs=p.states.filter(s=>s.rate!=="0");
  const used=inputs.filter(s=>steps.some(row=>row.signs[s.i]!=="0"));
  const show=all?inputs:used;
  return <div className="st-block lh-inputs">
    <div className="pg-line"><h3>Applied rates</h3>
      {inputs.length>used.length&&<Action aria-pressed={all} onClick={()=>more(!all)}>{all?"Active only":"Show zero inputs"}</Action>}
    </div>
    <p>Start from zero deviation. Hold each rate until the next switch. Unlisted rates stay at zero.</p>
    {show.length?<Pages rows={steps} count={6} unit="intervals" show={list=>list.map(row=><div key={row.begin} className="lh-step">
      <b>{at(p,row.begin)} – {at(p,row.end)} {p.unit}</b>
      <div>{show.map(s=>{
        const v=row.signs[s.i];
        return <div className="pg-line" key={s.i}><span>{p.coordinates[s.i].path}</span>
          <b data-sign={v}>{v==="0"?"0":(v==="+"?"+":"−")+format(s.rate,exact)} {p.coordinates[s.i].unit} / {p.unit}</b></div>;
      })}</div>
    </div>)}/>:<p>All applied rates are zero.</p>}
  </div>;
}
