"use client";

import { useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { SurfaceButton } from "@/components/ui/button";
import type { Audit } from "@/domain/studio/boundary/audit";
import { amount, bands, collapse, layoutBands, type Band, type Side } from "@/domain/studio/boundary/bands";
import { ink, number, useSize } from "../context";
import { toggleList } from "../controls";

export const precise=(n:number)=>!n?"0":Math.abs(n)<.001?n.toExponential(2):number(n);
export const signed=(n:number)=>(n>0?"+":"")+precise(n);
const colors={stock:ink(0),transit:ink(1),in:ink(6),out:ink(5),direct:ink(2),gap:"var(--critical-text)",more:"var(--text-secondary)"};
function draw(top:number,middle:number,size:number){
  const coast=(a:number,b:number)=>"C44 "+a+" 56 "+b+" 100 "+b;
  return "M0 "+top+coast(top,middle)+"V"+(middle+size)+"C56 "+(middle+size)+" 44 "+(top+size)+" 0 "+(top+size)+"Z";
}

export function BalanceDiagram({b,open}:{b:Audit;open:(item:Band)=>void}){
  const ref=useRef<HTMLDivElement>(null);
  const {w}=useSize(ref);
  const [active,point]=useState("");
  const all=bands(b),limit=w<500?5:6;
  const left=collapse(all.left,limit),right=collapse(all.right,limit);
  const maximum=Math.max(amount(left),amount(right));
  const n=Math.max(left.length,right.length);
  const height=Math.max(204,78+n*(w<500?43:35));
  const scale=maximum>0?Math.min(height*.78,height-n*(w<500?38:33))/maximum:0;
  function column(side:Side,list:Band[]){
    const rows=layoutBands(list,height,scale);
    const key=(i:number)=>side+i;
    return <div className={"sb-side-"+side}>
      <div className="sb-band-head">{side==="left"?"Start + in":"End + out"} <strong>{precise(amount(list))}</strong></div>
      <div className="sb-bands" style={{height}}>
        <svg aria-hidden="true" viewBox={"0 0 100 "+height} preserveAspectRatio="none">
          {rows.map(({top,middle,size,tone},i)=><g key={key(i)} fill={colors[tone]}
            opacity={active&&active!==key(i)?.32:1}>
            <path d={draw(top,middle,size)} fillOpacity={active===key(i)?.62:.33} />
            <rect width="1.55" height={size} y={top}/>
            <rect x="99" width="1" height={size} y={middle}/>
          </g>)}
        </svg>
        {rows.map((v,i)=><SurfaceButton key={key(i)} title={v.detail+" · "+v.amount+" "+b.unit}
          aria-label={v.name+" "+precise(v.amount)+", "+v.detail}
          surface="balanceBand" style={{top:v.top+v.size/2}} onClick={()=>open(v)}
          onPointerEnter={()=>point(key(i))} onPointerLeave={()=>point("")}
          onFocus={()=>point(key(i))} onBlur={()=>point("")}>
          <span className="st-clip">{v.name}</span>
          <b className="st-clip">{precise(v.amount)}</b>
        </SurfaceButton>)}
      </div>
    </div>;
  }
  return <div className="sb-diagram" ref={ref} role="group" aria-label="Material balance diagram">
    {maximum>0?<>{column("left",left)}{column("right",right)}</>:
      <p className="sb-empty">No stored quantity or boundary transfers in this interval. Inspect Transfers for internal activity.</p>}
  </div>;
}

const chartModes=["Change","Inventory","Residual"] as const;
type ChartMode=typeof chartModes[number];
export function HistoryChart({b,unit,setEdge}:{b:Audit;unit:string;setEdge:(which:"first"|"last",index:number)=>void}){
  const ref=useRef<HTMLDivElement>(null);
  const {w}=useSize(ref);
  const [mode,change]=useState<ChartMode>("Change");
  const [cursor,move]=useState<number>();
  const at=Math.min(b.steps,Math.max(0,(cursor??b.last)-b.first));
  const {visible,transit,gap,times}=b.history;
  const initial=mode==="Change";
  const lines=mode==="Residual"?[{name:"Residual",color:ink(5),values:gap}]:[
    {name:"Total",color:"var(--text-primary)",values:visible.map((v,i)=>v+transit[i]-(initial?b.totals.opening:0))},
    {name:"Stock",color:colors.stock,values:initial?visible.map(v=>v-visible[0]):visible},
    {name:"In transit",color:colors.transit,values:initial?transit.map(v=>v-transit[0]):transit}
  ];
  let lo=Infinity,hi=-Infinity;
  for(const line of lines)for(const n of line.values){lo=Math.min(lo,n);hi=Math.max(hi,n);}
  if(mode!=="Inventory"){lo=Math.min(lo,0);hi=Math.max(hi,0);}
  if(lo===hi){const span=Math.max(Math.abs(lo)*.05,1);lo-=span;hi+=span;}
  const wide=Math.max(174,w),height=138;
  const left=65,right=wide-10;
  const x=(i:number)=>left+(right-left)*i/b.steps,y=(v:number)=>9+(height-38)*(hi-v)/(hi-lo);
  const mid=lo<0&&hi>0&&Math.min(-lo,hi)/(hi-lo)>.19?0:(hi+lo)/2;
  const now=times[at];
  function stroke(values:number[]){
    // Preserve both extremes of a pixel bucket even at the longest allowed horizon.
    const step=Math.max(1,Math.floor(values.length/(2*(right-left))));
    let d="";
    function add(i:number){d+=(d?"L":"M")+x(i).toFixed(2)+" "+y(values[i]).toFixed(2);}
    add(0);
    for(let i=1;i<b.steps;i+=step){
      let a=i,z=i;
      for(let j=i+1;j<Math.min(i+step,b.steps);j++){
        if(values[j]<values[a])a=j;
        if(values[j]>values[z])z=j;
      }
      add(Math.min(a,z));if(a!==z)add(Math.max(a,z));
    }
    add(b.steps);return d;
  }
  return <section className="sb-history" aria-label="Balance over time">
    <div className="sb-line">
      {toggleList(chartModes,mode,change,"Balance series")}
      <span className="grow"/>
      <span>{number(now)} {unit}</span>
      <SurfaceButton surface="balanceLink" disabled={at===b.steps||at===0} onClick={()=>setEdge("first",b.first+at)}>Start here</SurfaceButton>
      <SurfaceButton surface="balanceLink" disabled={at===0||at===b.steps} onClick={()=>setEdge("last",b.first+at)}>End here</SurfaceButton>
    </div>
    <div className="sb-line sb-keys">{lines.map(line=><span key={line.name}>
      <i style={{background:line.color}}/>{line.name} <b>{precise(line.values[at])}</b>
    </span>)}</div>
    <div ref={ref} className="sb-plot">
      <svg viewBox={"0 0 "+wide+" "+height} width="100%" height={height} role="img"
        aria-label={mode+" in "+b.unit+" over "+b.steps+" steps"}>
        {[hi,mid,lo].map((v,i)=><g key={i}>
          <text x={left-9} y={y(v)+4} textAnchor="end">{precise(v)}</text>
          <line x1={left} x2={right} y1={y(v)} y2={y(v)}/>
        </g>)}
        {hi>0&&lo<0&&Math.abs(mid/(hi-lo))>.08&&<line className="sb-zero" x1={left} x2={right} y1={y(0)} y2={y(0)}/>}
        {lines.map(l=><path key={l.name} d={stroke(l.values)} fill="none" stroke={l.color} strokeWidth="1.5"/>)}
        <line className="sb-marker" x1={x(at)} x2={x(at)} y1={8} y2={height-28}/>
        {lines.map(l=><circle key={l.name} r="3" fill={l.color} cx={x(at)} cy={y(l.values[at])}/>)}
        <text x={left} y={height-8}>{number(b.start)} {unit}</text>
        <text x={right} y={height-8} textAnchor="end">{number(b.stop)} {unit}</text>
      </svg>
      <Input density="compact" type="range" min={b.first} max={b.last} step={1} value={at+b.first}
        aria-label="Inspect balance time" aria-valuetext={number(now)+" "+unit}
        onChange={(e)=>move(e.currentTarget.valueAsNumber)} />
    </div>
  </section>;
}
