"use client";

import {useState,useEffect} from "react";
import {Action} from "../../cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import type {PairRow} from "@/domain/studio/separation/flow";
import type {Controls} from "./selection";

type Scan={at:number;total:number;hits:PairRow[];active:boolean;issue?:string};
const initial:Scan={at:0,total:0,hits:[],active:false};
export function PairScan({r,visit,marked,panel,omit}:Controls){
  const [scan,set]=useState<Scan>(initial);
  const [limit,grow]=useState(18);
  const {pairs}=r.analysis;
  const size=pairs.pivots.length;
  useEffect(()=>{
    if(!scan.active)return;
    let frame=0,at=scan.at,total=scan.total;
    const hits=scan.hits.slice();
    function run(){
      const start=performance.now();
      try{
        do{
          const row=pairs.row(pairs.pivots[at++]);
          if(row.count){total+=row.count;hits.push(row);}
        }while(at<size&&performance.now()-start<8);
        set({at,total,hits:[...hits],active:at<size});
      }catch{
        set({...initial,issue:"Could not check this batch. Start a fresh study."});
      }
    }
    frame=requestAnimationFrame(run);
    return ()=>cancelAnimationFrame(frame);
  },[pairs,size,scan]);
  function name(rank:number){
    const {wire}=r.byRank.get(rank)!;
    return wire.source+" → "+wire.target;
  }
  function take(a:number,b:number){
    omit([...r.omit,a,b]);
  }
  if(panel.rank!==undefined){
    const rank=panel.rank;
    return <>
      <SurfaceButton className="sx-text rx-back" onClick={()=>visit({tab:"pairs"})}>← Pair scan</SurfaceButton>
      <p>Wire {rank} · {name(rank)}</p>
      <strong>{marked.length-1} {marked.length===2?"partner":"partners"}</strong>
      {marked.length<2&&<p>No second wire reduces the count when each alone leaves it unchanged.</p>}
      {marked.slice(1,limit+1).map(n=><div key={n} className="rx-duo">
        <strong>Wire {n}</strong><small>{name(n)}</small>
        <Action onClick={()=>take(rank,n)}>Omit {rank} and {n}</Action>
      </div>)}
      {marked.length>limit+1&&<Action onClick={()=>grow(limit+30)}>More partners</Action>}
    </>;
  }
  return <>
    <strong>Paired outages</strong>
    <p>Find two wires that reduce the route count together while either one alone leaves it unchanged.</p>
    {size===0?<p>No pair fits these conditions. Every wire on the listed paths already belongs to a minimum cut, or no routes remain.</p>:<>
      {scan.issue&&<p role="alert">{scan.issue}</p>}
      <div className="sx-row">
        <strong data-pairs={scan.total}>{scan.total} {scan.at===size?scan.total===1?"pair":"pairs":"found so far"}</strong>
        <small>{scan.at} / {size} {size===1?"check":"checks"}</small>
      </div>
      {scan.at<size?<Action onClick={()=>set({...scan,active:!scan.active})}>
        {scan.active?"Pause":scan.at?"Resume":"Find pairs"}
      </Action>:<p>All candidates checked. Each pair appears once under the first affected wire in Paths.</p>}
      {scan.hits.slice(0,limit).map(({rank,count,first})=><div className="rx-duo" key={rank}>
        <strong>Wire {rank} · {count} {count===1?"pair":"pairs"}</strong>
        <small>{name(rank)}</small>
        <small>With {first} · {name(first!)}</small>
        <div className="sx-actions"><Action onClick={()=>take(rank,first!)}>Omit {rank} and {first}</Action>
          <SurfaceButton className="sx-text" onClick={()=>visit({tab:"pairs",rank})}>All partners</SurfaceButton>
        </div>
      </div>)}
      {scan.hits.length>limit&&<Action onClick={()=>grow(limit+30)}>More pairs</Action>}
    </>}
  </>;
}
