"use client";

import { useState } from "react";
import type { Audit } from "@/domain/studio/boundary/audit";
import type { OriginResult } from "@/domain/studio/origins/solve";
import { number, useStudio } from "../context";
import { toggleList } from "../controls";

const ends=["Maximum","Minimum"] as const;
export function Cuts({r,b}:{r:OriginResult;b:Audit}){
  const [view,set]=useState<typeof ends[number]>("Maximum");
  const {a}=useStudio();
  const high=view==="Maximum";
  const cut=high?r.cuts.maximum:r.cuts.minimum;
  const time=(i:number)=>number(b.history.times[i-b.first]);
  return <div className="so-cuts sb-table">
    <div className="so-line">
      {toggleList(ends,view,set,"Limiting cut")}
      <span className="so-right">{high?"Selected exits":"Other exits"} · {number(cut.total)}</span>
    </div>
    <p>{high?"Together these transfers limit how much of the marked input can reach the selected exits.":
      "At most "+number(cut.total)+" can go elsewhere. Subtract that from the marked input of "+number(r.supply)+" to get the minimum."} Each row groups limiting steps between its first and last times.</p>
    <div className="sb-table-scroll"><table aria-label="Limiting movements">
      <thead><tr><th>Movement</th><th>Span · {a.book.time.unit}</th><th>Steps</th><th>Capacity</th></tr></thead>
      <tbody>{cut.lines.map(v=><tr key={v.id}>
        <th scope="row"><b>{v.name}</b><small>{v.id}</small></th>
        <td>{time(v.first)} – {time(v.last)}</td><td>{v.count}</td><td title={String(v.volume)}>{number(v.volume)}</td>
      </tr>)}</tbody>
    </table></div>
    {!cut.lines.length&&<p>No positive capacity crosses this cut.</p>}
  </div>;
}

export function Distribution({r}:{r:OriginResult}){
  return <div className="so-distribution sb-table">
    <p>All exits over the balance interval. Columns show two feasible allocations of the marked input. Each row includes the complete exit, even if you selected a narrower output window.</p>
    <div className="sb-table-scroll"><table aria-label="Material destinations">
      <thead><tr><th>Exit</th><th>Total</th><th>At min</th><th>At max</th></tr></thead>
      <tbody>{r.destinations.map(v=><tr key={v.key} data-chosen={r.output.keys.includes(v.key)}>
        <th scope="row"><b>{v.name}</b><small>{v.key}</small></th>
        <td>{number(v.total)}</td>
        {[v.atMinimum,v.atMaximum].map((x,i)=><td title={String(x)} key={i}>
          <div className="so-bar"><span style={{width:Math.min(100,100*(x/v.total))+"%"}}/>{number(x)}</div>
        </td>)}
      </tr>)}</tbody>
    </table></div>
    <p>The minimum and maximum apply to the chosen group. They do not bound every row separately. Numerical residuals are listed outside this table.</p>
  </div>;
}
