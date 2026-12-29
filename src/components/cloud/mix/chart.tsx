"use client";

import {useEffect,useRef,useState} from "react";
import type {Range,Result} from "../../../../integrations/fabric1/work-mix.mjs";

export const amount=(v:number,digits=2)=>v.toLocaleString("en-US",{maximumFractionDigits:digits});
export const point=(n:number)=>n===0?"0":Math.abs(n)<.00005?(n>0?"<+0.005":">−0.005"):
  (n>0?"+":"−")+amount(Math.abs(n)*100,4);
export const interval=([a,b]:Range)=>(a===b?point(a):point(a)+" to "+point(b))+" pp";
export const percent=(n:number)=>n>0&&n<.00005?"<0.005%":amount(100*n)+"%";
export const shift=(n:number|null)=>n===null?"Never":n===0?"At reference":percent(n/10000);

function ticks(lo:number,hi:number){
  const span=Math.max(.02,hi-lo);
  const power=10**Math.floor(Math.log10(span/4));
  const step=([1,2,2.5,5,10].find(v=>v*power*4>=span)??10)*power;
  const bottom=Math.floor(lo/step),top=Math.max(bottom+1,Math.ceil(hi/step));
  return Array.from({length:top-bottom+1},(_,i)=>(bottom+i)*step);
}

export function MixChart({result,change}:{result:Result;change:(v:number)=>void}){
  const box=useRef<HTMLDivElement>(null);
  const [width,set]=useState(610);
  useEffect(()=>{
    const observer=new ResizeObserver(([entry])=>{if(entry.contentRect.width)set(Math.floor(entry.contentRect.width));});
    if(box.current)observer.observe(box.current);
    return ()=>observer.disconnect();
  },[]);
  const {lines:[lower,upper],bounded,shiftBP,targetBP}=result;
  const radius=shiftBP/10000,goal=targetBP/10000;
  const [a,b]=result.any;
  const axis=ticks(Math.min(0,a,goal),Math.max(0,b,goal));
  const start=axis[0],stop=axis[axis.length-1];
  const small=width<420;
  const left=small?45:55,right=width-21,top=15,bottom=small?176:211;
  const x=(v:number)=>left+v*(right-left);
  const y=(v:number)=>bottom-(v-start)/(stop-start)*(bottom-top);
  const encode=(items:Range[])=>items.map(([u,v])=>x(u)+","+y(v)).join(" ");
  const label="Delivery change "+interval(bounded)+" at up to "+percent(radius)+" redistribution. Target "+point(goal)+" pp.";
  return <div className="wm-chart" ref={box}>
    <div className="wm-line">
      <span>Change in delivery · pp</span>
      <span className="wm-legend"><i/>Range <i/>Target</span>
    </div>
    <svg viewBox={"0 0 "+width+" "+(bottom+32)} role="img" aria-label={label}
      data-box={[left,right,top,bottom,start,stop].join(" ")}
      onPointerDown={e=>{
        const {x:x0,width:w}=e.currentTarget.getBoundingClientRect();
        const fraction=((e.clientX-x0)*width/w-left)/(right-left);
        if(fraction>=0&&fraction<=1)change(Math.round(10000*fraction));
      }}>
      {axis.map(v=><g key={v}>
        <line x1={left} x2={right} y1={y(v)} y2={y(v)} stroke={v===0?"var(--line-strong)":"var(--line-border)"}/>
        <text x={left-9} y={y(v)+4} textAnchor="end">{amount(v*100,3)}</text>
      </g>)}
      {(small?[0,.25,.5,.75,1]:[0,.1,.2,.3,.4,.5,.6,.7,.8,.9,1]).map(v=>
        <text key={v} x={x(v)} y={bottom+21} textAnchor="middle">{percent(v)}</text>)}
      <polygon points={encode([...lower,...upper.slice().reverse()])} fill="var(--info-wash)"/>
      {[lower,upper].map((line,i)=><polyline key={i} points={encode(line)} fill="none" stroke="var(--info-text)" strokeWidth="1.6"/>)}
      <line className="wm-target" x1={left} x2={right} y1={y(goal)} y2={y(goal)}
        stroke="var(--caution-text)" strokeDasharray="4 4" strokeWidth="1.4"/>
      <line className="wm-marker" x1={x(radius)} x2={x(radius)} y1={top} y2={bottom}
        stroke="var(--text-secondary)" strokeWidth="1"/>
      {bounded.map((v,i)=><circle key={i} cx={x(radius)} cy={y(v)} r="3.8"
        fill="var(--info-text)" stroke="var(--surface-canvas)" strokeWidth="1.4"/>)}
    </svg>
    <div className="wm-axis">Maximum share of starts moved</div>
  </div>;
}
