"use client";

import { useRef } from "react";
import { SurfaceButton } from "@/components/ui/button";
import { type Branch, type Arrangement } from "@/domain/studio/sharing/partition";
import { parentOf } from "@/domain/studio/format";
import { prettyUnit } from "@/domain/studio/evaluate";
import type { Result } from "@/domain/studio/sharing/compare";
import { useStudio, useSize, number } from "../context";

type Spot={path:string;parent?:string;at:number;depth:number;owner?:string};

export function Ownership({tree,plan,result,selected,choose}:{
  tree:Branch;plan:Arrangement;result?:Result;selected:string;choose:(path:string)=>void;
}){
  const {a,report}=useStudio();
  const root=useRef<HTMLDivElement>(null);
  const {w}=useSize(root);
  const spots:Spot[]=[],active=new Set(plan.active);
  const byKey=new Map<string,Spot>();
  let levels=1,rows=0;
  function visit(node:Branch,depth:number,parent?:string,owner?:string):number{
    levels=Math.max(levels,depth+1);
    if(active.has(node.path))owner=node.path;
    const spot:Spot={depth,path:node.path,parent,owner,at:0};
    spots.push(spot);byKey.set(spot.path,spot);
    const next=node.children.map(c=>visit(c,depth+1,node.path,owner));
    spot.at=next.length?(next[0]+next.at(-1)!)/2:rows++;
    return spot.at;
  }
  visit(tree,0);
  const compact=w<levels*155||spots.length>60;
  const gap=34, span=(w+gap)/levels, height=61;
  const inventory=result?.locations;
  const names=(path:string)=>a.scopes.get(parentOf(path))?.name??path;
  const level=(path:string)=>{
    if(!inventory){
      const s=report?.run.series[path];
      return s&&[s[0],s.at(-1)!];
    }
    const pair=inventory.find(x=>x[0]===path);
    return pair&&[pair[1],pair[2]];
  };
  return <div className="ss-network" role="group" aria-label="Physical storage and connected systems">
    <div ref={root} className="ss-tree" data-small={compact} style={{height:compact?undefined:height*rows}}>
      {!compact&&<svg aria-hidden="true" width={w} height={height*rows}>
        {spots.map(s=>{
          if(!s.parent)return;
          const x=span*s.depth,y=(s.at+.5)*height,from=(byKey.get(s.parent)!.at+.5)*height;
          return <path key={s.path} data-joined={s.owner!==s.path&&!!s.owner}
            d={"M"+(x-gap)+" "+from+" H"+(x-gap/2)+" V"+y+" H"+x}/>;
        })}
      </svg>}
      {spots.map(s=>{
        const held=s.owner===s.path, parked=!s.owner;
        const state=held?"Stock":parked?"Idle":"Shared";
        const part=a.variables.get(s.path)?.part;
        const initial=a.sharing?.members.get(s.path)?.fallback??(part?.kind==="stock"?part.initial:"");
        const units=prettyUnit(part&&"unit" in part?part.unit:undefined);
        const values=held?level(s.path):undefined;
        const label=held?(values?number(values[0])+" → "+number(values[1])+" "+units:"Physical stock"):
          parked?"Idle · 0 "+units:"Uses "+names(s.owner!);
        return <SurfaceButton key={s.path} surface="stockBranch" aria-label={s.path+" · "+state+" · "+label}
          title={s.path+" · "+label+" · Standalone "+initial+" "+units}
          aria-pressed={s.path===selected} onClick={()=>choose(s.path)} data-state={state}
          style={compact?{marginInlineStart:Math.min(7,s.depth)*13}:{top:(s.at+.5)*height,left:s.depth*span,width:span-gap}}>
          <b>{names(s.path)}</b><span>{label}</span>
        </SurfaceButton>;
      })}
    </div>
    <div className="ss-row ss-legend">
      <span><i/>Physical stock</span><span>Opening → final</span>
      <span>{spots.length-active.size-plan.idle.length} sharing</span>
      {!!plan.idle.length&&<span>{plan.idle.length} idle</span>}
      {inventory&&inventory.length<active.size&&<span>First {inventory.length} levels shown</span>}

    </div>
  </div>;
}
