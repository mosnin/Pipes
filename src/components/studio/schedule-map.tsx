"use client";

import { useMemo, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { ArrowLeft, ArrowRight } from "@/components/ui/icon";
import type { Family, Order, ScheduleSpec } from "@/domain/studio/schedules/family";
import type { Study } from "@/domain/studio/study";
import { describeOrder } from "@/domain/studio/schedules/case";
import { useStudio } from "./context";
import { symbol } from "./schedule-setup";
import { OrderDetails } from "./schedule-trace";

const outcome={pass:"Pass",fail:"Fail",gain:"Gain",regression:"Loss",uncertain:"Uncertain",pending:"Planned"};
const tag=(o:Order)=>o.lanes.map(symbol).join("");
type Props={family:Family;inspected?:number;s:ScheduleSpec;data?:Study;selectStart?:(seq:number[])=>void};

export function OrderMatrix({family,s,data,selectStart,inspected}:Props) {
  const stats=data?.schedules;
  const {a}=useStudio();
  const names=new Map(a.book.scenarios?.map(t=>[t.id,t.name]));
  const rows=useMemo(()=>family.orders.map(order=>{
    const detail=data && describeOrder(data,order);
    return {order,detail,change:detail?.change??"pending" as const};
  }),[family,data]);
  const initial=inspected??stats?.regressions[0]??stats?.uncertain[0]??stats?.designs.at(-1)?.firstFail??stats?.gains[0]??0;
  const [index,pick]=useState(initial);
  const [prefix,focus]=useState<number[]>(s.prefix);
  const [filter,show]=useState<keyof typeof outcome|"all">("all");
  const branch=rows.filter(r=>prefix.every((k,i)=>r.order.lanes[i]===k));
  const subset=branch.filter(r=>filter==="all" || r.change===filter);
  const selected=subset.find(t=>t.order.index===index)??subset[0];
  const current=subset.indexOf(selected);
  const changes=Array.from(new Set(rows.map(r=>r.change)));
  function enter(next:number[]) {
    focus(next);show("all");
    const first=rows.find(r=>next.every((k,i)=>r.order.lanes[i]===k));
    if(first) pick(first.order.index);
  }
  return <div className="sg-orders">
    <div className="st-block st-list sg-index">
      <div className="st-strip">
        <h3>Order map · {subset.length}</h3>
        <div className="st-actions">
          <Action disabled={current<=0} aria-label="Previous order" onClick={()=>pick(subset[current-1].order.index)}><ArrowLeft/></Action>
          <Action disabled={current===subset.length-1} aria-label="Next order" onClick={()=>pick(subset[current+1].order.index)}><ArrowRight/></Action>
        </div>
      </div>
      <div className="sg-branch">
        <SurfaceButton onClick={()=>enter(s.prefix)} aria-pressed={prefix.length===s.prefix.length}>
          {s.prefix.length?s.prefix.map(symbol).join(""):"All starts"}
        </SurfaceButton>
        {prefix.slice(s.prefix.length).map((k,i)=>
          <SurfaceButton key={i} onClick={()=>enter(prefix.slice(0,s.prefix.length+1+i))}
            aria-pressed={i===prefix.length-s.prefix.length-1}>{symbol(k)}</SurfaceButton>)}
        {selectStart && prefix.length>s.prefix.length && <Action onClick={()=>selectStart(prefix)}>Fix these turns</Action>}
      </div>
      {prefix.length<s.slots && <div className="sg-forks">
        {s.lanes.map((l,i)=>{
          const group=branch.filter(r=>r.order.lanes[prefix.length]===i);
          return <SurfaceButton key={i} onClick={()=>enter([...prefix,i])} aria-label={"Next turn "+symbol(i)}>
            <span>{symbol(i)} · {names.get(l.source)??l.source}</span>
            <small>{data?data.candidates.map(c=>group.filter(t=>t.detail?.designs[c.id].ok).length+"/"+group.length).join(" → ")
              :group.length+" orders"}</small>
          </SurfaceButton>;
        })}
      </div>}
      {data && <div className="sg-filters">
        <SurfaceButton aria-pressed={filter==="all"} onClick={()=>show("all")}>All {branch.length}</SurfaceButton>
        {changes.map(v=>{
          const hits=branch.filter(t=>t.change===v);
          return <SurfaceButton key={v} aria-pressed={v===filter} data-change={v} disabled={!hits.length}
            onClick={()=>show(v)}>{outcome[v]} {hits.length}</SurfaceButton>;
        })}
      </div>}
      <div className="sg-grid" role="group" aria-label="Generated orders">
        {subset.map(({order:r,change})=><SurfaceButton key={r.index} aria-label={"Order "+r.index+" · "+tag(r)+" · "+outcome[change]}
          aria-pressed={r===selected?.order} title={tag(r)+" · "+outcome[change]} data-change={change}
          onClick={()=>pick(r.index)}>{r.index}{change!=="pass" && change!=="pending" && <i aria-hidden="true">{change==="gain"?"+":change==="uncertain"?"?":"−"}</i>}</SurfaceButton>)}
      </div>
      <p>{data ? data.candidates.length>1?"Branch counts show reference → candidate passes. Gains and losses compare the same order.":"Branch counts show orders passed.":
        "Select a stream to narrow the map. A fixed start changes the plan only when you apply it."}</p>
    </div>
    {selected && <OrderDetails key={selected.order.index} order={selected.order} data={data} s={s} detail={selected.detail}/>}
  </div>;
}
