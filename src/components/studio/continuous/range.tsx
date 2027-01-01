"use client";

import {useLayoutEffect,useRef,useState,type PointerEvent} from "react";
import {Input} from "@/components/ui/input";
import type {Check} from "@/domain/studio/continuous/solver";
import type {Playback} from "@/domain/studio/continuous/play";

export const words={safe:"Within limits",inconclusive:"Unresolved",violation:"Limit crossed"};
export function brief(v:string|number|undefined,accuracy=6){
  if(v===undefined)return "—";
  const x=Number(v);
  return !Number.isFinite(x)?String(v):x===0?"0":String(Number(x.toPrecision(accuracy)));
}
export const when=(i:number,step:string)=>brief(i*Number(step),8);
export function Range({item,step,clock,at,move,run}:{item:Check;step:string;clock:string;at:number;move:(i:number)=>void;
  run?:Playback["readings"][number]}){
  const el=useRef<SVGSVGElement>(null);
  const [width,set]=useState(600);
  useLayoutEffect(()=>{
    const node=el.current;
    if(!node)return;
    const observer=new ResizeObserver(entries=>set(Math.max(214,Math.round(entries[0].contentRect.width))));
    observer.observe(node);
    return ()=>observer.disconnect();
  },[]);
  const {cells,points,target}=item;
  const L=width<370?45:65,T=12,R=width-9,B=width<370?159:184;
  const n=run?run.series.length-1:cells.length;
  const ends=run?run.series:cells;
  const limits=[target.lo,target.hi].filter((v):v is number=>v!==undefined);
  const lo=Math.min(...limits,...ends.map(p=>Number(p.low)));
  const hi=Math.max(...limits,...ends.map(p=>Number(p.high)));
  const margin=(hi-lo||Math.max(Math.abs(lo),1))*.08;
  const min=lo-margin,max=hi+margin;
  const X=(i:number)=>L+(R-L)*i/Math.max(n,1);
  const Y=(v:string|number)=>T+(B-T)*(max-Number(v))/(max-min);
  const stride=Math.max(1,Math.ceil(n/Math.max(48,R-L)));
  const groups=Array.from({length:Math.ceil(n/stride)},(_,k)=>{
    const from=k*stride,to=Math.min(n,(k+1)*stride);
    const span=cells.slice(from,to);
    return {from,to,low:Math.min(...span.map(c=>Number(c.low))),high:Math.max(...span.map(c=>Number(c.high))),
      open:span.some(c=>c.possible.length)};
  });
  const edge=(i:number,y:number)=>X(i).toFixed(2)+","+Y(y).toFixed(2);
  const area=groups.map(g=>edge(g.from,g.high)+" "+edge(g.to,g.high))
    .concat([...groups].reverse().map(g=>edge(g.to,g.low)+" "+edge(g.from,g.low))).join(" ");
  const dots=points.filter(p=>p.i%stride===0||p.i===n);
  const locate=(e:PointerEvent<SVGSVGElement>)=>{
    const rect=e.currentTarget.getBoundingClientRect();
    const i=Math.round(((e.clientX-rect.left)*width/rect.width-L)*n/(R-L));
    move(Math.max(0,Math.min(i,n)));
  };
  const current=run?.series[at]??points[at];
  const nTicks=width<440?2:4;
  return <div className="ct-chart">
    <svg ref={el} width="100%" height={B+26} role="img" aria-label={target.path+(run?" sampled replay":" continuous range and endpoint cases")}
      onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);locate(e);}}
      onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))locate(e);}}>
      {Array.from({length:5},(_,i)=>{
        const v=lo+(hi-lo)*i/4;
        if(lo===hi&&i)return null;
        return <g key={i}>
          <path d={"M"+L+" "+Y(v)+"H"+R} className="ct-gridline"/>
          <text x={L-7} y={Y(v)+3.5} textAnchor="end">{brief(Math.abs(v)<(hi-lo)*1e-9?0:v,width<370?2:4)}</text>
        </g>;
      })}
      {Array.from({length:n?nTicks+1:1},(_,j)=><text key={j} x={X(j*n/nTicks)} y={B+17}
        textAnchor={j===0?"start":j===nTicks?"end":"middle"}>{brief(j*n/nTicks*Number(step),5)}{j===nTicks?" "+clock:""}</text>)}
      {run?<polyline className="ct-trace" points={run.series.map(z=>edge(z.i,Number(z.low))).join(" ")}/>:<>
        {groups.filter(g=>g.open).map(g=><rect key={g.from} className="ct-uncertain" x={X(g.from)} y={T} width={X(g.to)-X(g.from)} height={B-T}/>)}
        <polygon points={area} className="ct-band"/>
        {dots.map(p=><g key={p.i} className="ct-end" data-hit={!!p.outside.length}>
          <circle cx={X(p.i)} cy={Y(p.minimum)} r={n>120?1:1.7}/>
          <circle cx={X(p.i)} cy={Y(p.maximum)} r={n>120?1:1.7}/>
        </g>)}
      </>}
      {limits.map(v=><line key={v} x1={L} x2={R} y1={Y(v)} y2={Y(v)} className="ct-limit"/>)}
      <path d={"M"+X(at)+" "+T+"V"+B} className="ct-cursor"/>
      {current&&[current.low,current.high].map((y,i)=><circle key={i} cx={X(at)} cy={Y(y)} r={3} className="ct-pin"/>)}
    </svg>
    <Input density="compact" aria-label="Inspect time" type="range" min={0} max={n} value={at} onChange={e=>move(e.currentTarget.valueAsNumber)}
      aria-valuetext={when(at,step)+" "+clock} style={{width:"calc(100% - "+(L-5)+"px)",marginInlineStart:L-7}}/>
    <div className="ct-legend">
      {run?<span className="ct-lit">One input · sampled</span>:<>
        <span className="ct-lit">Continuous bound</span><span>Attainable bounds at readings</span>
      </>}
      <span className="ct-warn">{limits.length===2?"Limits":target.lo!==undefined?"Lower limit":"Upper limit"} {limits.map(String).join(" to ")}</span>
    </div>
  </div>;
}
