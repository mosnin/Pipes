import { SurfaceButton } from "@/components/ui/button";
import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import type {Report} from "@/domain/studio/modes/receipt";
import type {Decision} from "@/domain/studio/modes/study";
import {prettyUnit} from "@/domain/studio/evaluate";
import {Menu} from "../controls";
import {number} from "../context";

export const loadName=(n:number)=>n?"Load "+n:"Nominal";
export function state(r:Decision){
  return r.status==="invalid"?"Invalid":r.status==="unchecked"?"No checks":r.status==="miss"?"Miss":
    r.confidence==="clear"?"Clear":r.confidence==="conditional"?"Overlap":"Partial";
}
export function worst(s:Report,r:Decision,metric:number){
  const m=s.readings[metric],v=r.data[metric];
  if(!m||!v)return state(r);
  if(m.min!==undefined&&m.max===undefined)return number(Math.min(...v));
  return number(Math.max(...v));
}

export type Pick={s:Report;r:Decision;choose:(row:Decision)=>void};
function Caption(){
  return <div className="im-key">
    <span data-mark="clear">Clear</span>
    <span data-mark="conditional">Overlaps a miss or unknown</span>
    <span data-mark="blocked">Miss or unknown</span>
  </div>;
}

export function Matrix({s,r,choose}:Pick){
  const [x,across]=useState(1),[y,down]=useState(0);
  const [metric,select]=useState(0);
  const [grid,setGrid]=useState(true);
  const [filter,setFilter]=useState("All");
  const ok=s.list.length>=2&&s.summary.complete;
  const table=grid&&ok;
  const cases=(i:number)=>s.list[i].spec.cases;
  const labels=s.list.map((item,i)=>({label:item.path||item.name,value:String(i)}));
  const m=s.readings[metric];
  const u=m&&prettyUnit(m.unit);
  function at(i:number,j:number){
    return s.rows.find(t=>t.cases.every((v,k)=>v===(k===y?i:k===x?j:r.cases[k])))!;
  }
  const rows=s.rows.filter(z=>filter==="All"||(filter==="Issues"?z.status!=="pass":z.confidence==="conditional"));
  return <div className="im-map st-block">
    <div className="pg-line">
      <h3>{table?"Load combinations":"Cases"}</h3>
      {ok&&<Action onClick={()=>setGrid(!grid)}>{table?"Show list":"Show matrix"}</Action>}
    </div>
    {!!s.readings.length&&<Menu label="Measurement" options={s.readings.map((t,i)=>({value:String(i),
      label:(t.scope?t.scope+" · ":"")+t.name+(t.unit?" · "+prettyUnit(t.unit):"")}))}
      value={String(metric)} choose={v=>select(Number(v))}/>}
    {table?<>
      {s.list.length>2&&<div className="im-pair">{[y,x].map((idx,i)=><Menu label={i?"Columns":"Rows"} key={i}
        options={labels} value={String(idx)} choose={v=>{
          const n=Number(v);
          if(!i){if(x===n)across(y);down(n);}
          else{if(y===n)down(x);across(n);}
        }}/>)}</div>}
      <div className="im-caption" data-testid="mode-grid-key">
        <span>Rows · {s.list[y].path}</span><span>Columns · {s.list[x].path}</span>
      </div>
      <div className="im-clip" tabIndex={0} role="region" aria-label="Load combinations">
        <table className="im-grid">
          <thead><tr><th>{u||"Case"}</th>{cases(x).map((_,j)=><th scope="col" key={j}>{j}</th>)}</tr></thead>
          <tbody>{cases(y).map((_,i)=><tr key={i}>
            <th scope="row">{i}</th>
            {cases(x).map((_,j)=>{
              const row=at(i,j);
              return <td key={j}>
                <SurfaceButton type="button" data-mark={row.confidence} aria-pressed={r.id===row.id}
                  aria-label={"Combination "+row.id+" · "+state(row)}
                  onClick={()=>choose(row)}>
                  {worst(s,row,metric)}{row.confidence==="conditional"?<sup>?</sup>:row.confidence==="blocked"?<sup>×</sup>:null}
                </SurfaceButton>
              </td>;
            })}
          </tr>)}</tbody>
        </table>
      </div>
      <Caption/>
      <small>0 is nominal. {m?m.min!==undefined&&m.max===undefined?"Lower of both simulation steps.":"Higher of both simulation steps.":""}
        {" "}Status includes every check.{s.list.length>2?" Other copies use the selected combination.":""}</small>
    </>:<>
      <Menu label="Filter" options={["All","Issues","Overlap"]} value={filter} choose={setFilter}/>
      {!s.summary.complete&&<small>Only this page was tested. Reading decisions require a complete study.</small>}
      <div className="im-list">
        {!rows.length&&<p>No cases in this filter.</p>}
        {rows.map(row=><SurfaceButton type="button" key={row.id} aria-label={"Combination "+row.id+" · "+state(row)}
          aria-pressed={row.id===r.id} onClick={()=>choose(row)}>
          <b>#{row.id}</b><span>{row.cases.join(" / ")}</span>
          <span data-mark={row.confidence}>{state(row)}</span><span>{worst(s,row,metric)}</span>
        </SurfaceButton>)}
      </div>
    </>}
  </div>;
}
