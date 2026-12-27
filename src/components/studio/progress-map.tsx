"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import { SurfaceButton } from "@/components/ui/button";
import { retains, type Progress, type ProgressPath } from "@/domain/studio/progress";
import type { Exploration, Step } from "@/domain/studio/states";
import { useSize } from "./context";

type Review=Extract<Progress,{projection:unknown}>;
type Pos={x:number;y:number};

/** Lay out a bounded window of actual states in decreasing worst-case
 * distance. Never merge two states. Reorder each layer by its neighbours
 * for a quieter drawing, keeping the selected path in the window. */
function arrange(g:Exploration,p:Review,path:ProgressPath,focus:number) {
  const {rank}=p.game,{reachable,maxWait}=p.projection;
  const pivot=reachable.has(focus) ? rank[focus] : rank[0];
  const first=Math.min(maxWait,Math.max(12,pivot+6)), last=Math.max(0,first-12);
  const cols=Array.from({length:first-last+1},()=>[] as number[]);
  const seen=new Set<number>();
  const add=(v:number)=>{
    const col=cols[first-rank[v]];
    if(!col || !reachable.has(v) || col.length===8 || seen.has(v)) return;
    seen.add(v); col.push(v);
  };
  add(focus);
  add(path.start);
  for(const e of path.moves) add(e.to);
  if(reachable.has(focus)) for(const e of g.nodes[focus].out) if(retains(p.game,e)) add(e.to);
  for(const id of reachable) add(id);
  const positions=new Map<number,number>();
  const order=(col:number[])=>col.forEach((v,i)=>positions.set(v,i-(col.length-1)/2));
  cols.forEach(order);
  for(let k=0;k<4;k++) {
    const forward=k%2===0;
    for(const col of (forward ? cols : [...cols].reverse())) {
      const scores=new Map<number,number>();
      for(const v of col) {
        let n=0,sum=0;
        for(const e of (forward ? g.nodes[v].incoming : g.nodes[v].out)) {
          const other=forward ? e.from : e.to;
          if(rank[e.from]===rank[e.to]+1 && seen.has(other)) {
            sum+=positions.get(other)!;
            n++;
          }
        }
        scores.set(v,n ? sum/n : positions.get(v)!);
      }
      col.sort((a,b)=>scores.get(a)!-scores.get(b)! || a-b);
      order(col);
    }
  }
  const hot=new Set(path.moves);
  const routes:Step[]=[];
  let edges=0;
  for(const v of seen) for(const e of g.nodes[v].out) {
    if(!retains(p.game,e) || !seen.has(e.to)) continue;
    // Display one-event rank drops. Show the reset only along the active
    // path. Skipped layers remain selectable in the event inspector.
    if(rank[v]===rank[e.to]+1 || hot.has(e)) {
      if(routes.length<300 || hot.has(e)) routes.push(e);
      edges++;
    }
  }
  routes.sort((x,y)=>Number(hot.has(x))-Number(hot.has(y)));
  return {first,cols,positions,routes,edges,hot,seen,height:Math.max(...cols.map(c=>c.length))};
}

export function ProgressMap({g,p,path,focus,visit}:{
  g:Exploration;p:Review;path:ProgressPath;focus:number;visit:(id:number)=>void
}) {
  const ref=useRef<HTMLDivElement>(null);
  const size=useSize(ref);
  const {first,cols,positions,routes,edges,hot,seen,height}=useMemo(
    ()=>arrange(g,p,path,focus),[g,p,path,focus]);
  const vertical=size.w<515 && cols.length>=5;
  const wide=Array.from(seen).some(i=>i>999);
  const slim=vertical && size.w<365 && !wide;
  const min=wide ? 59 : slim ? 36 : 46;
  const rows=Math.max(3,height);
  const side=vertical ? slim ? 21 : 32 : 0;
  const w=Math.max(size.w,vertical ? min*rows+side : cols.length*(min+5));
  const h=vertical ? 36*cols.length+12 : 38+31*rows;
  const {rank}=p.game;
  const node=(d:number,offset:number):Pos=> vertical
    ? {x:side+(w-side)*(.5+offset/rows),y:24+36*d}
    : {x:w*(d+.5)/cols.length,y:33+(h-38)*(.5+offset/rows)};
  const point=(i:number)=>node(first-rank[i],positions.get(i)!);
  const curve=(e:Step)=>{
    const a=point(e.from),b=point(e.to);
    if(rank[e.from]===0) {
      if(vertical) return `M${a.x} ${a.y} H${w-4} V${b.y} H${b.x}`;
      return `M${a.x} ${a.y} V23 H${b.x} V${b.y}`;
    }
    if(vertical) return `M${a.x} ${a.y} C${a.x} ${a.y+16} ${b.x} ${b.y-16} ${b.x} ${b.y}`;
    const m=(a.x+b.x)/2;
    return `M${a.x} ${a.y} C${m} ${a.y} ${m} ${b.y} ${b.x} ${b.y}`;
  };
  useLayoutEffect(()=>{
    const el=ref.current;
    const item=el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if(!el || !item) return;
    const {left,right}=item.getBoundingClientRect(),box=el.getBoundingClientRect();
    if(right>box.right || left<box.left) el.scrollLeft=item.offsetLeft-el.clientWidth/2;
  },[focus,w]);
  const route=new Set([path.start,...path.moves.map(e=>e.to)]);
  return <div className="pr-plot">
    <div ref={ref} className="pr-map" role="group" aria-label="State map by events remaining">
      <div data-slim={slim} style={{width:w,height:h}}>
        <svg width={w} height={h} aria-hidden="true">
          {cols.map((_,d)=>{
            const a=node(d,0);
            return <text key={d} x={vertical ? 12 : a.x} y={vertical ? a.y+4 : 13} textAnchor="middle">{first-d}</text>;
          })}
          {routes.map((e,i)=><path key={i} d={curve(e)} data-lit={hot.has(e)} data-reset={rank[e.from]===0}/>)}
        </svg>
        {cols.flat().map(i=>{
          const {x,y}=point(i);
          return <SurfaceButton key={i} surface="studioRank" aria-pressed={i===focus}
            aria-label={"Inspect S"+i+", "+rank[i]+" events left"} title={"S"+i+" · "+(rank[i] ? rank[i]+" events remaining" : "Checkpoint")}
            style={{left:x,top:y}} data-route={route.has(i)} data-target={rank[i]===0}
            onClick={()=>visit(i)}>S{i}</SurfaceButton>;
        })}
      </div>
    </div>
    <div className="pr-key">
      <span>Events left</span><span>Longest path</span><span>Checkpoint</span>
      <span>{seen.size} of {p.projection.reachable.size} states</span>
    </div>
    <small>{edges>routes.length || seen.size<p.projection.reachable.size ? "Partial map. " : ""}Lines show single-rank steps and the selected return. Inspect a state for all events.</small>
  </div>;
}
