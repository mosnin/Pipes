import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import {ChevronRight} from "@/components/ui/icon";
import type {Demand} from "@/domain/studio/capacity";
import type {Layout} from "@/domain/studio/reservation/layout";
import type {Pressure} from "@/domain/studio/reservation/pressure";
import {describe} from "@/domain/studio/projection";
import {Pick,useStudio} from "../context";

type Breakdown={
  pool:Demand;tree:Layout;test:Pressure;edit:(path:string)=>void;tryAmount:(amount:number)=>void;
};
export const n=(value:number)=>value.toLocaleString("en-US");
const pages=8;

function trace(tree:Layout,focus:number){
  const chain=[];
  for(let i=focus;i>=0;i=tree.rows[i][0])chain.unshift(i);
  return chain;
}

export function Evidence({pool,tree,test,edit,tryAmount}:Breakdown){
  const {a}=useStudio();
  const [focus,drill]=useState(0);
  const [page,turn]=useState(0);
  const [mode,show]=useState("Load tree");
  const selected=test.selected.length>0;
  const available=["Load tree",...(selected?["Selected"]:[]),...(tree.gaps.length?["Missing"]:[]),
    ...(test.frontier.length&&test.frontier[0].count?["Thresholds"]:[])];
  const current=available.includes(mode)?mode:"Load tree";
  const walk=current==="Load tree",ranges=current==="Thresholds";
  const here=focus<tree.rows.length?focus:0;
  const ids=walk?tree.children[here]:current==="Selected"?test.selected:tree.gaps;
  const length=ranges?test.frontier.length:ids.length;
  const start=Math.min(page,Math.floor(Math.max(0,length-1)/pages))*pages;
  const {active,local,held}=test.trace;
  const used=new Set(active);
  const label=(i:number)=>describe(a,pool.shares[i].path);
  const go=(i:number)=>{drill(i);turn(0);};
  const chain=trace(tree,here);
  const visible=chain.length>4?[0,-1,...chain.slice(-2)]:chain;
  return <div className="resv-evidence">
    <nav className="st-segments" aria-label="Review evidence">
      {available.map(t=><SurfaceButton key={t} aria-pressed={current===t} onClick={()=>{show(t);turn(0);}}>{t}</SurfaceButton>)}
    </nav>
    <div className="st-block">
      {walk?<div>
        <nav aria-label="Capacity path" className="resv-crumb">
          {visible.map(i=>i===-1?<small key={i}>…</small>:<SurfaceButton key={i} title={pool.shares[i].path}
            aria-current={i===here?"location":undefined} onClick={()=>go(i)}>{i!==0&&<ChevronRight/>}{label(i)}</SurfaceButton>)}
        </nav>
        <p>{n(local[here])} local · {tree.rows[here][2]?"One child at a time":"Children may overlap"} · {n(held[here])} total
          {!used.has(here)?" · Outside this peak":""}</p>
        {!length&&<Action onClick={()=>edit(pool.shares[here].path)}>Edit local reservation</Action>}
      </div>:<p>{ranges?"Each row shows the smallest amount per charge that can exceed the limit at that count. Only improvements are listed.":
        current==="Selected"?"One smallest set of missing reservations that exceeds the limit. All other gaps stay at zero.":
        "Every undeclared installation. An explicit zero is a declaration. Editing a definition changes its other copies too."}</p>}
      {ranges?<table data-wide={test.frontier.some(p=>p.known+p.count*p.amount>=1e6)}><thead><tr><th>Charges</th><th>Per charge</th><th>Demand</th><th/></tr></thead>
        <tbody>{test.frontier.slice(start,start+pages).map(p=>
          <tr key={p.count} data-active={p.count===test.count}><td>{n(p.count)} <span className="resv-caption">charges</span></td><td data-label="Per charge">{n(p.amount)}</td>
            <td data-label="Demand">{n(p.known+p.count*p.amount)}</td><td><Action aria-label={"Try "+n(p.amount)+" per charge"} onClick={()=>tryAmount(p.amount)}>Try</Action></td></tr>)}</tbody>
      </table>:!!length&&<table data-wide={test.peak>=1e6}><thead><tr><th>Installation</th><th>Local</th><th>Peak</th><th/></tr></thead>
        <tbody>{ids.slice(start,start+pages).map(i=>{
          const {path,declared}=pool.shares[i];
          const canDrill=walk&&!!tree.children[i].length;
          return <tr key={path} data-away={!used.has(i)}>
            <td>
              {canDrill?<SurfaceButton surface="studioReservation" title={path} onClick={()=>go(i)}><ChevronRight/>{label(i)}</SurfaceButton>:
                <Pick path={path} open>{label(i)}</Pick>}
              <small>{path?path.split(".").join(".\u200b"):"Root"}{!used.has(i)?" · Off path":""}</small>
              {walk&&<div className="resv-track" aria-hidden="true"><div style={{width:100*held[i]/Math.max(held[here],1)+"%"}}/></div>}
            </td>
            <td data-label="Local">{n(local[i])}{!declared&&<small>Test</small>}</td><td data-label="Peak">{n(held[i])}</td>
            <td><Action aria-label={"Edit reservation at "+(path||"root")} onClick={()=>edit(path)}>Edit</Action></td>
          </tr>;
        })}</tbody>
      </table>}
      {length>pages&&<div className="st-inline"><small>{n(start+1)}–{n(Math.min(length,start+pages))} of {n(length)}</small>
        <Action disabled={!start} onClick={()=>turn(start/pages-1)}>Previous</Action>
        <Action disabled={start+pages>=length} onClick={()=>turn(start/pages+1)}>Next</Action></div>}
      {ranges&&<small>Demand includes the listed charges on the busiest compatible branch.</small>}
      {walk&&!!length&&<small>Bars show each branch relative to its parent. Only one maximizing child counts under an exclusive schedule.</small>}
    </div>
  </div>;
}
