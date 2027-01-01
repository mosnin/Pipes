"use client";

import { Select } from "@/components/ui/select";
import {useState,type KeyboardEvent} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {Action} from "../../cloud/ui";
import {describe,type PortStudy,type Pair,type Binding,type Request,type Verdict} from "@/domain/studio/ports/study";

type Props={v:PortStudy;apply:(p:Partial<Request>)=>void};
export const relation={internal:"Local",external:"Via host",both:"Both",outside:"Outside scope",none:"No path"};
export const names={inflow:"Inflow",outflow:"Outflow",info_in:"Signal in",info_out:"Signal out"};
export const outcomes:Record<Verdict|"partial"|"unset",string>={fail:"Fail",pass:"Pass",partial:"Partial",unset:"No rules",unknown:"Unknown"};
const symbol=(p:Pair)=>!p.resolved?"?":p.level===null?p.inside?"Local":"–":(p.inside?"Both ":"")+"+"+p.level;
const title=(p:Pair)=>p.from+" → "+p.to+" · "+relation[describe(p)]+(p.level?" · "+p.level+" up":"")+(p.same?" · Same binding":"");
const scale=(p:Binding)=>names[p.kind]+(p.unit?" · "+p.unit:"");
const at=(i:number,n:number)=>Math.floor(i/n)*n;

function Window({label,first,last,size,move}:{label:string;first:number;last:number;size:number;move:(i:number)=>void}){
  return <label>{label}
    <Select size="sm" aria-label={label} value={String(first)}
      onValueChange={choice=>move(Number(choice))}
      options={Array.from({length:Math.ceil(last/size)},(_,j)=>({
        value:String(j*size),label:`${j*size+1}–${Math.min(last,(j+1)*size)}`
      }))} />
  </label>;
}
function Matrix({v,apply}:Props){
  const {ports,table,from,to}=v;
  const rows=12,cols=10;
  const r=ports.indexOf(from),c=ports.indexOf(to);
  const [first,row]=useState(at(r,rows)),[left,col]=useState(at(c,cols));
  const n=ports.length;
  const [roving,aim]=useState<{i:number;j:number}>();
  const shown=ports.slice(left,left+cols);
  const focus=r>=first&&r<first+rows&&c>=left&&c<left+cols;
  function move(e:KeyboardEvent<HTMLButtonElement>,i:number,j:number){
    const next=e.key==="ArrowRight"?[i,j+1]:e.key==="ArrowLeft"?[i,j-1]:
      e.key==="ArrowDown"?[i+1,j]:e.key==="ArrowUp"?[i-1,j]:
      e.key==="Home"?[i,left]:e.key==="End"?[i,left+shown.length-1]:undefined;
    if(!next)return;
    e.preventDefault();
    const dest=e.currentTarget.closest("table")?.querySelector<HTMLButtonElement>('[data-point="'+next.join("-")+'"]');
    if(!dest)return;
    aim({i:next[0],j:next[1]});dest.focus();
  }
  const atRow=roving?.i??(focus?r:first),atCol=roving?.j??(focus?c:left);
  const onPage=atRow>=first&&atRow<first+rows&&atCol>=left&&atCol<left+cols;
  const counts=v.summary;
  return <>
    <div className="ports-line ports-key">
      <strong>{counts.ports} ports · {counts.quantities} bindings</strong>
      <div>
        <span data-type="internal">Local {counts.internal}</span>
        <span data-type="external">Via host {counts.external}</span>
        <span data-type="both">Both {counts.both}</span>
        <span>None {counts.none}</span>
        {!!counts.outside&&<span>Outside {counts.outside}</span>}
      </div>
    </div>
    {n>cols&&<div className="ports-window">
      {n>rows&&<Window label="Rows" first={first} last={n} size={rows} move={row}/>}
      <Window label="Columns" first={left} last={n} size={cols} move={col}/>
      {!focus&&<Action onClick={()=>{row(at(r,rows));col(at(c,cols));}}>Find pair</Action>}
    </div>}
    <div className="ports-grid">
      <table aria-label="Port connections" data-n={shown.length}>
        <thead><tr><th scope="col">From ↓ To →</th>
          {shown.map(p=><th key={p.id} title={p.name+" · "+scale(p)} scope="col" data-lit={p===to}>
            <span>{p.id}</span>
          </th>)}
        </tr></thead>
        <tbody>{ports.slice(first,first+rows).map((p,id)=>
          <tr key={p.id}><th scope="row" title={p.name} data-lit={p===from}>
            <span>{p.id}</span><small>{scale(p)}</small>
          </th>{shown.map((q,x)=>{
            const i=first+id,j=left+x;
            const k=table[i][j],current=p===from&&q===to;
            return <td key={q.id} data-type={describe(k)}>
              <SurfaceButton data-point={i+"-"+j} data-binding={k.same} title={title(k)} aria-label={title(k)}
                tabIndex={(onPage?atRow===i&&atCol===j:!x&&!id)?0:-1} aria-pressed={current} onKeyDown={e=>move(e,i,j)}
                onClick={()=>{aim(undefined);apply({fromPort:p.id,toPort:q.id});}}>{symbol(k)}</SurfaceButton>
            </td>;
          })}</tr>
        )}</tbody>
      </table>
    </div>
    <small className="ports-foot">+1 needs the parent. +2 needs its parent. A dot marks a shared binding. Each path needs at least one wire.</small>
  </>;
}

function Copies({v,apply}:Props){
  const {copies,part,summary:s}=v;
  return <section className="ports-siblings" aria-label="Comparison by installation">
    <div className="ports-line">
      <strong>{s.copies} {s.copies===1?"installation":"installations"}</strong>
      <span>{s.from} → {s.to}</span>
    </div>
    <div className="ports-labels"><span>Location</span><span>Path</span><span>Host</span><span>Checks</span></div>
    {copies.map(c=><SurfaceButton key={c.part.path} surface="portCopy" onClick={()=>apply({focus:c.part.path})}
      aria-pressed={c.part===part}>
      <span>{c.part.path||"Root"}</span>
      <span data-type={describe(c.pair)}>{relation[describe(c.pair)]}</span>
      <span title={c.limit}>{c.limit===undefined?"–":c.limit||"Root"}</span>
      <span data-status={s.rules?c.status:"unset"}>{s.rules?outcomes[c.status]:"–"}</span>
    </SurfaceButton>)}
    {!s.complete&&<div className="ports-line">
      <Action disabled={!s.first} onClick={()=>apply({first:Math.max(0,s.first-v.pageSize)})}>Previous</Action>
      <span>{s.first+1}–{s.first+s.checked} of {s.copies}</span>
      <Action disabled={s.nextCopy===null} onClick={()=>apply({first:s.nextCopy??0})}>Next</Action>
    </div>}
  </section>;
}

export function Connections({v,apply}:Props){
  return <div className="ports-matrix">
    <Matrix v={v} apply={apply} key={v.part.definition}/>
    <Copies v={v} apply={apply}/>
  </div>;
}
