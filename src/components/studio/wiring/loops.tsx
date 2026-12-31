import { SurfaceButton } from "@/components/ui/button";
import {useEffect,useState} from "react";
import {Action} from "@/components/cloud/ui";
import {controlWorker,sendControl} from "../control-thread";
import type {Book} from "@/domain/studio/format";
import type {Circuits} from "@/domain/studio/wiring/circuits";
import type {Proof} from "@/domain/studio/wiring/record";
import type {Candidate} from "@/domain/studio/wiring/study";
import type {Answer} from "./trace";

const signs={B:"Balancing",R:"Reinforcing","?":"Unknown sign"};
type Detail={p:Proof;c:Candidate;data:Circuits};

function Routes({p,c,data:{cycles,open}}:Detail){
  const [active,pick]=useState(0);
  const loop=cycles[active];
  const [start,offset]=useState(0);
  const label=(i:number)=>p.sources[c.assignment[i]].path+" → "+p.targets[i].path;
  const address=new Map(p.targets.map((t,i)=>[t.address,i]));
  const paths=loop?.edges.slice(start,start+16)??[];
  return <>
    <div className="pg-line"><h3>{cycles.length} return {cycles.length===1?"path":"paths"}</h3><small>{open.length} inputs without a return</small></div>
    {!!cycles.length&&<div className="fw-cycles">{cycles.map((r,i)=>
      <SurfaceButton key={i} type="button" aria-pressed={i===active} aria-label={"Inspect loop "+(i+1)}
        onClick={()=>{pick(i);offset(0);}}>
        <span>{i+1} · {signs[r.sign]}</span>
        <span>{r.inputs.map(k=>p.targets[k].owner).filter((v,k,l)=>l.indexOf(v)===k).join(" / ")}</span>
        <span>{r.edges.length} steps</span>
      </SurfaceButton>)}</div>}
    {loop&&<>
      <div className="pg-line fw-cycle">
        <h3>{signs[loop.sign]} · {loop.edges.length} steps</h3>
        <small>{loop.delayed?"Explicit delay":"No explicit delay"}{loop.ties.length?" · Other shortest paths exist":""}</small>
      </div>
      <div className="fw-paths" role="list" aria-label="Feedback path">
        {paths.map((e,j)=>{
          const i=address.get(e.to);
          const change=i!==undefined&&p.sources[c.assignment[i]].address===e.from;
          return <div key={e.id} role="listitem" data-new={change}>
            <span>{start+j+1}</span><span>{e.from}</span>
            <span title={e.polarity==="+"?"Same direction":e.polarity==="-"?"Opposite direction":"Sign unresolved"}>
              {e.polarity==="-"?"−":e.polarity} →</span>
            <span>{e.to}</span>
            <small>{change?"New link":e.material?"Stock effect":"Signal"}{e.delayed?" · delayed":""}</small>
          </div>;
        })}
      </div>
      {loop.edges.length>16&&<div className="pg-line">
        <Action disabled={!start} onClick={()=>offset(start-16)}>Previous steps</Action>
        <Action disabled={start+16>=loop.edges.length} onClick={()=>offset(start+16)}>Next steps</Action>
      </div>}
      <details><summary>New inputs traced here</summary>{loop.inputs.map(i=><p key={i}>{label(i)}</p>)}</details>
    </>}
    {!!open.length&&<details><summary>Signals without a return path</summary>{open.map(i=><p key={i}>{label(i)}</p>)}</details>}
    <p>One shortest feedback path per new link, grouped by circuit. A minus sign reverses direction. An odd number of reversals balances a loop.</p>
    <small>Signs use declared effects and local responses in the nominal run. A loop can change sign under other loads. Check stability separately.</small>
  </>;
}

export function Loops({p,c,book}:{p:Proof;c:Candidate;book:Book}){
  const [data,set]=useState<Answer>();
  useEffect(()=>{
    if(c.status==="invalid")return;
    let active=true;
    const w=controlWorker<Answer>();
    w.onmessage=e=>{if(active)set(e.data);w.terminate();};
    w.onerror=issue=>{if(active)set({issue});w.terminate();};
    sendControl(w,{view:"trace",book,request:p.request,rank:c.rank});
    return ()=>{active=false;w.terminate();};
  },[p,c,book]);
  return <div className="st-block">
    {c.status==="invalid"?<p>Choose a layout with a completed simulation.</p>:
      !data?<p role="status">Tracing the nominal model…</p>:
      "issue" in data?<p role="alert">{data.issue}</p>:<Routes p={p} c={c} data={data}/>}
  </div>;
}
