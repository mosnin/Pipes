"use client";

import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import {signal} from "@/domain/studio/choice/grid";
import {trial,type Assessment} from "@/domain/studio/choice/study";
import {useStudio} from "../context";
import {Menu} from "../controls";

const labels={clear:"Pass",excluded:"Fail",open:"Open"};
const tint={clear:"good",excluded:"warn",open:"info"};
const size=12;
export function Cases({result:r}:{result:Assessment}){
  const {problem:p,decision:d,plan}=r;
  const {a,keepPolicyTrial,change}=useStudio();
  const focus=d.blocked??d.firstOpen??d.witness??0;
  const [row,go]=useState(focus),[filter,only]=useState("all");
  const [option,pick]=useState(()=>Math.max(0,d.rows[focus].options.findIndex(t=>t.state==="open")));
  const filtered=p.rows.map((_,i)=>i).filter(i=>filter==="all"||d.rows[i].options.some(t=>t.state===filter));
  const pos=filtered.indexOf(row);
  const first=Math.max(0,Math.floor(pos/size)*size);
  const o=d.rows[row].options[option],name=p.alternatives[option],cell=p.rows[row];
  const coordinates=(i:number)=>p.axes.map((_,k)=>signal(p,i,k)).join(" / ");
  const ledger=d.ledger[row],checks=r.cases?.[row][option];
  const values=cell.values[name].slice(1);
  const jump=(i:number)=>{only("all");go(i);};
  const count=(value:string)=>d.rows.filter(row=>row.options.some(x=>x.state===value)).length;
  return <>
    <div className="fp-box">
      <div className="fp-line">
        <h3>Choice by condition</h3>
        <Menu label="Show rows" value={filter} options={[
          {value:"all",label:"All · "+p.rows.length},
          ...(["open","excluded","clear"] as const).map(value=>({value,label:labels[value]+" · "+count(value),disabled:!count(value)}))]}
          choose={v=>{only(v);go(v==="all"?0:Math.max(0,d.rows.findIndex(r=>r.options.some(x=>x.state===v))));}}/>
      </div>
      <div className="fp-matrix" data-fit={p.alternatives.length<=3} role="region" aria-label="Choice results by condition" tabIndex={0}>
        <table><thead><tr><th scope="col">Condition</th>
          {p.alternatives.map(v=><th scope="col" key={v}>{v}</th>)}<th scope="col">Regret</th></tr></thead>
          <tbody>{filtered.slice(first,first+size).map(i=>
            <tr key={i} data-active={i===row}>
              <th scope="row"><SurfaceButton onClick={()=>go(i)}>{i+1} · {coordinates(i)}</SurfaceButton></th>
              {d.rows[i].options.map((item,k)=><td key={k}>
                <SurfaceButton aria-label={"Condition "+(i+1)+" "+p.alternatives[k]+" "+labels[item.state]} aria-pressed={i===row&&k===option}
                  data-tone={tint[item.state]} onClick={()=>{go(i);pick(k);}}>
                  {labels[item.state]} <span>{item.cost}</span>
                </SurfaceButton></td>)}
              <td>{d.ledger[i]?.loss??"—"}</td>
            </tr>)}</tbody>
        </table>
      </div>
      <div className="fp-line">
        <small>{p.axes.map(x=>x.name).join(" / ")} · Costs in {p.unit}{p.alternatives.length>3?" · Scroll for more choices":""}</small>
        {filtered.length>size&&<div className="fp-actions">
          <Action disabled={!first} onClick={()=>go(filtered[first-size])}>Previous</Action>
          <span>{first+1}–{Math.min(first+size,filtered.length)}</span>
          <Action disabled={first+size>=filtered.length} onClick={()=>go(filtered[first+size])}>Next</Action>
        </div>}
      </div>
      <div className="fp-actions">
        {d.witness!==null&&<Action onClick={()=>jump(d.witness!)}>Worst case</Action>}
        {d.firstOpen!==null&&<Action onClick={()=>{jump(d.firstOpen!);pick(d.rows[d.firstOpen!].options.findIndex(x=>x.state==="open"));}}>First open</Action>}
        {d.blocked!==null&&<Action onClick={()=>jump(d.blocked!)}>First blocked</Action>}
      </div>
    </div>
    <div className="fp-box">
      <div className="fp-line">
        <h3>Condition {row+1} · {name}</h3>
        <strong data-tone={tint[o.state]}>{labels[o.state]} · {o.cost} {p.unit}</strong>
      </div>
      <small>{p.axes.map((q,i)=>q.name+" = "+signal(p,row,i)+(plan.probes[q.name]?"":" (hidden)")).join(" · ")}</small>
      <div>{p.limits.map((limit,i)=>{
        const v=values[i],item=checks?.[i];
        return <div className="fp-data" key={limit}>
          <span>{item?.path??limit}</span>
          {item&&item.by!==null&&<small>Crossing {item.from}–{item.by} {a.book.time.unit}</small>}
          <span data-tone={v===null?"info":v>0?"warn":"good"}>{v===null?"Open":v>0?"Fail":"Pass"}{!item&&v!==null?" · "+v:null}</span>
        </div>;
      })}</div>
      {plan.kind==="system"&&<div>
        <Action onClick={()=>{
          keepPolicyTrial({book:a.book,plan:trial(plan,cell.at,option)});
          change("Continuous");
        }}>Open continuous check</Action>
      </div>}
    </div>
    {ledger&&<div className="fp-box">
      <h3>Rule replay · Condition {row+1}</h3>
      <small>Audit only · The readings below are taken from the selected condition.</small>
      {ledger.history.map(h=><div className="fp-line" key={h.probe}>
        <span>{h.probe} = {h.value}</span><small>Fee {plan.probes[h.probe].cost} · Wait {h.elapsed}</small>
      </div>)}
      <div className="fp-line"><strong>{ledger.action}</strong><strong>Regret {ledger.loss}</strong></div>
      <small>Choice difference {ledger.regret} + fees {ledger.fee} + wait {ledger.wait}</small>
    </div>}
  </>;
}
