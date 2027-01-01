"use client";

import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { blockers, follow, retained } from "@/domain/studio/schedules/authority";
import type { Dispatch } from "@/domain/studio/schedules/dispatch";
import { walk } from "@/domain/studio/schedules/strategy";
import { DispatchGraph } from "./dispatch-graph";
import { symbol } from "./schedule-setup";
import { useStudio } from "./context";

export const label=(v:number[])=>v.map(symbol).join("");
export const word=(d:Dispatch,i:number)=>label([...d.game.fixed,...Array.from(
  {length:d.game.slots-d.game.fixed.length},(_,t)=>Math.floor(i/d.game.width**t)%d.game.width)]);
type Props={d:Dispatch;path:number[];go:(p:number[])=>void;order:(i:number)=>void};

export function DispatchWalk({d,path,go,order}:Props) {
  const {a}=useStudio();
  const {root,machine,game}=d;
  const node=follow(root,path);
  const cursor=machine && walk(machine,path);
  const lost=node.status==="fail";
  const admitted=node.kept>0;
  const indexes=(admitted?retained(node):blockers(node)).sort((a,b)=>a-b);
  return <>
    <div className="st-block st-list dp-walk">
      <div className="st-strip">
        <h3>{node.owner?"Turn "+node.turn+" of "+game.slots+" · "+(node.owner==="outside"?"Outside request":"Dispatcher"):"Order "+node.index}</h3>
        <span>{cursor?"Q"+cursor.id+" · ":""}{node.kept} viable {node.kept===1?"order":"orders"}</span>
      </div>
      <div className="dp-path">
        {!!game.fixed.length && <span>Fixed {label(game.fixed)}</span>}
        <SurfaceButton aria-pressed={!path.length} onClick={()=>go([])}>Start</SurfaceButton>
        {path.map((k,i)=><SurfaceButton key={i} aria-pressed={i===path.length-1}
          aria-label={"Through turn "+(game.fixed.length+i+1)} onClick={()=>go(path.slice(0,i+1))}>{symbol(k)}</SurfaceButton>)}
        {!!path.length && <Action onClick={()=>go(path.slice(0,-1))}>Back one turn</Action>}
      </div>
      {node.owner && <div className="dp-branches">
        {node.children.map((t,i)=>{
          const name=a.book.scenarios?.find(s=>s.id===d.streams[i])?.name??d.streams[i];
          return <SurfaceButton key={i} onClick={()=>go([...path,i])} aria-label={"Inspect "+symbol(i)+" on turn "+node.turn}>
            <span>{symbol(i)} · {name}</span>
            <small data-ok={!!t.kept}>{t.kept?t.kept+" viable":t.possible?"Uncertain":"No response"}</small>
          </SurfaceButton>;
        })}
      </div>}
      <p>{!node.owner?(admitted?"This order passed the selected tests.":lost?"This order failed a selected test.":"The measurements are inconclusive."):
        node.owner==="dispatcher"?(admitted?"Choose any viable branch. Inspect a closed branch to see where it fails.":
          lost?"Every choice can lead to failure.":"A choice depends on an unresolved test."):
          admitted?"All streams have a viable response. The requester is free to choose.":
          lost?"An outside request can force a failure.":"At least one outside request needs another test."}</p>
      {path.length>0 && !cursor && <p className="sg-alert">This is a hypothetical continuation outside the policy.</p>}
      {node.index!==undefined && <Action onClick={()=>order(node.index!)}>Inspect order {node.index}</Action>}
    </div>
    {machine && <div className="st-block st-list dp-model">
      <div className="st-strip"><h3>Policy graph</h3><span>{machine.states.length} states · {machine.choices} transitions</span></div>
      <DispatchGraph machine={machine} path={path} go={go}/>
      <small>Circles accept outside requests. Squares mark dispatcher turns. The double ring ends the order. {machine.prefixes} histories share {machine.states.length} states.</small>
    </div>}
    <div className="st-block st-list">
      <div className="st-strip">
        <h3>{admitted?"Retained orders":lost?"Forced failures":"Unresolved responses"}</h3>
        <span>{indexes.length}</span>
      </div>
      {!admitted && node.owner && <p>The examples cover every dispatcher response and one adverse choice at each outside turn.</p>}
      <div className="dp-witness">{indexes.map(i=><SurfaceButton key={i} onClick={()=>order(i)}
        aria-label={"Inspect order "+i+" "+word(d,i)} title={game.outcomes[i]}>
        <small>{i}</small> {word(d,i)}{game.outcomes[i]==="unknown"?" ?":""}
      </SurfaceButton>)}</div>
    </div>
  </>;
}
