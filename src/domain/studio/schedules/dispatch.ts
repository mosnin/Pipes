import type { Study } from "@/domain/studio/study";
import { fail } from "@/domain/studio/format";
import { orderResults } from "@/domain/studio/schedules/run";
import { authority, blockers, decide, follow, openTurns, retained, type Game, type Verdict } from "./authority";
import { strategy } from "./strategy";

export type Target=number|"both";
export type Limits={control?:number[];outside?:number[]};

/** Combine designs only at the same order of the same experiment. Never
 * splice two receipts together by order number alone. A known failure of
 * either controller excludes the order even if its peer is uncertain. */
export function gameFor(data:Study,target:Target=data.selected) {
  const s=data.spec.schedules??fail("Choose a schedule comparison.");
  const review=data.schedules??fail("Missing schedule results.");
  const ids=target==="both"?[0,1]:[target];
  if(ids.some(i=>!Number.isInteger(i)||!review.designs[i])) fail("Choose a tested design.");
  const outcomes=Array.from({length:review.orders},(_,index):Verdict=>{
    const tests=ids.map(i=>orderResults(data,i,index));
    if(tests.some(t=>t.row && !t.unstable && !t.ok)) return "fail";
    if(tests.every(t=>t.ok && !t.unstable))return "pass";
    return "unknown";
  });
  const game:Game={width:s.lanes.length,slots:s.slots,fixed:s.prefix,outcomes};
  const exposure=review.overlap.length;
  const verified=ids.every(i=>review.designs[i].verified);
  return {game,ids,exposure,verified,cadence:s.cadence,paired:data.spec.finer,streams:s.lanes.map(l=>l.source)};
}
export function assignment(game:Game,{control,outside=[]}:Limits={}) {
  const free=openTurns(game);
  if(outside.some(t=>!free.includes(t))||new Set(outside).size!==outside.length)
    fail("Reserve only distinct turns after the fixed start.");
  const available=free.filter(t=>!outside.includes(t));
  const plan=authority(game,available);
  const choice=control??plan.recommended.turns;
  if(choice.some(t=>!available.includes(t)))fail("Leave reserved outside turns open.");
  const root=decide(game,choice);
  const machine=root.kept?strategy(root):undefined;
  return {plan,control:[...choice].sort((a,b)=>a-b),outside:[...outside].sort((a,b)=>a-b),root,machine};
}
export function dispatch(data:Study,target:Target,bounds?:Limits) {
  const source=gameFor(data,target);
  return {...source,...assignment(source.game,bounds)};
}
export type Dispatch=ReturnType<typeof dispatch>;

export function dispatchAt(s:Dispatch,path:number[]) {
  const node=follow(s.root,path);
  const examples=blockers(node);
  const reachable=!!s.root.kept && path.every((_,i)=>!!follow(s.root,path.slice(0,i+1)).kept);
  return {path,reachable,owner:node.owner??"done",turn:node.owner?node.turn:undefined,
    status:node.status,kept:node.kept,possible:node.possible,index:node.index,
    children:node.children.map(({status,kept,possible,index},lane)=>({lane,status,kept,possible,index})),
    witnesses:examples.length,first:examples[0]??retained(node)[0]};
}
