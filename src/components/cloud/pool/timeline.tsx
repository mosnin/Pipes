"use client";
import {useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import type {Complete,Move} from "@/domain/cloud/coordinated/game";
import {begin,advance,measure,obstruction,trace,type History} from "@/domain/cloud/coordinated/play";
import {options} from "@/domain/cloud/coordinated/game";
import {Action,Modes} from "../ui";
import {download,fmt} from "./chart";
import "./wave.css";

type Props={g:Complete;names:string[];unit:string;open:(id:string)=>void;sample?:boolean};
const letter=(lane:number)=>"ABCD"[lane];
const role=(m:Move)=>m.owner==="dispatcher"?"Dispatcher":m.owner==="fixed"?"Fixed":"Outside";
const range=(n:number)=>Array.from({length:n},(_,i)=>i);

function Matrix({g,names,focus,pick,lanes,live}:{g:Complete;names:string[];focus:number;
  pick:(n:number)=>void;lanes:History;live?:ReturnType<typeof measure>}){
  const slots=range(g.end);
  const selected=g.moves[focus];
  const totals=slots.map(()=>0);
  const index=new Map(g.moves.map((m,i)=>{
    const v=lanes.get(m.id);
    if(v!==undefined)totals[m.slot-1]+=g.tracks[m.cell].amounts[v];
    return [m.id,i];
  }));
  return <div className="wv-grid" role="region" aria-label="Sequence by slot">
    <table><thead><tr><th scope="col">Slot</th>{slots.map(i=><th key={i} scope="col" data-focus={selected.slot===i+1}>{i+1}</th>)}</tr></thead>
    <tbody>{g.tracks.map((track,row)=><tr key={track.id}>
      <th scope="row" data-focus={selected.cell===row}>{names[row].replace(/ (\d+)$/,"\u00a0$1")}</th>
      {slots.map(t=>{
        const id=track.tasks[t+1-track.start];
        if(!id)return <td key={t} className="wv-empty">–</td>;
        const at=index.get(id)!,m=g.moves[at];
        const lane=lanes.get(id);
        const value=lane===undefined?"Open":letter(lane);
        const label=names[row]+" · Slot "+m.slot+" · "+role(m)+" · "+value;
        return <td key={t}><SurfaceButton surface="waveCell" type="button" aria-label={label} title={label+" · Wave "+m.wave}
          aria-pressed={focus===at} data-role={m.owner} data-open={lane===undefined} onClick={()=>pick(at)}>
          {lane===undefined?"·":value}<span>{m.wave}</span>
        </SurfaceButton></td>;
      })}
    </tr>)}</tbody>
    <tfoot><tr><th scope="row">{live?"Reported":"Rehearsal"}</th>{slots.map(i=><td key={i}>{fmt(totals[i])}</td>)}</tr>
      {live&&<tr><th scope="row">Still possible</th>{live.slots.map(s=><td key={s.slot}>{fmt(s.possible)}</td>)}</tr>}
      <tr><th scope="row">Reserved peak</th>{slots.map(i=><td key={i}>{fmt(g.root.peaks[i])}</td>)}</tr>
    </tfoot></table>
  </div>;
}

export function Blocked({g,names,prefix=[]}:{g:Complete;names:string[];prefix?:number[]}) {
  const proof=obstruction(g,prefix,512);
  const branch=proof.rows.some(row=>g.moves[row.move].owner==="dispatcher");
  const [all,show]=useState(false);
  const lines=all?proof.rows:proof.rows.slice(0,6);
  return <div className="wv-proof">
    <p>{branch?"At every response, the outside team can force a later overload. Follow each row from its parent.":
      "These requests can still arrive. Their combined demand would cross the limit."}</p>
    <ol data-expanded={all}>{lines.map(({move,index,parent,lane,load,over})=>{
      const m=g.moves[move];
      return <li key={index}>
        <span>{index+1}{branch&&parent>=0?" ← "+(parent+1):""}</span>
        <span>{names[m.cell]} · {role(m)} {letter(lane)}</span>
        <span>Slot {m.slot}</span><strong data-over={over>0}>{fmt(load)} / {fmt(g.capacity)}</strong>
      </li>;
    })}</ol>
    {proof.rows.length>6&&<Action onClick={()=>show(!all)}>{all?"Show fewer":"All "+proof.rows.length+" moves"}</Action>}
    {!proof.complete&&<small>Only the first {proof.rows.length} moves of the explanation are shown.</small>}
  </div>;
}

function rehearsal(g:Complete,cast:History) {
  let s=begin(g);
  const prefix=g.moves.map(m=>{
    const list=options(g,s.node,s.local).filter(e=>e.next?.kept);
    const chosen=list.find(e=>e.lane===cast.get(m.id))??list[0];
    s=advance(g,s,chosen);
    return chosen.lane;
  });
  return trace(g,prefix);
}

function scenario(g:Complete,kind:"heavy"|"mixed"):History {
  const cast:History=new Map();
  for(const m of g.moves)if(m.turn===1&&m.owner==="outside")
    cast.set(m.id,m.cell<2||kind==="mixed"&&m.cell===3?1:0);
  return cast;
}

export function Rehearse({g,names,unit,sample,open}:Props){
  const [cast,update]=useState<History>(()=>sample?scenario(g,"heavy"):new Map());
  const [example,select]=useState<"heavy"|"mixed"|"manual">(sample?"heavy":"manual");
  const [id,focus]=useState(()=>sample?g.tracks[1].tasks[1]:"");
  const rows=rehearsal(g,cast);
  const selected=rows.find(m=>m.id===id)??rows.find(m=>m.owner==="dispatcher")??rows[0];
  const {index,choices}=selected;
  function choose(lane:number){
    const next=new Map(cast);
    // Keep external requests fixed when testing another response.
    // Later dispatch choices are recomputed under the revised prefix.
    for(const m of rows.slice(index+1))if(m.owner==="dispatcher")next.delete(m.id);
    next.set(selected.id,lane);
    update(next);select("manual");
  }
  const lanes=new Map(rows.map(m=>[m.id,m.lane]));
  const pick=(k:number)=>focus(rows[k].id);
  const reset=(kind:"heavy"|"mixed")=>{
    update(scenario(g,kind));select(kind);focus(g.tracks[1].tasks[1]);
  };
  return <section className="wv-replay" aria-label="Rehearsal">
    <div className="pl-tools">
      <strong>Rehearse an order</strong>
      {sample&&<Modes label="Outside requests" value={example} choices={[["heavy","Both A"],["mixed","A and B"]]}
        onSelect={v=>{if(v!=="manual")reset(v);}}/>}
      <div className="pl-buttons">
        {!sample&&<Action onClick={()=>update(new Map())}>Reset choices</Action>}
        <Action onClick={()=>download("coordination-example",{format:"fabric1.rehearsal.v1",timing:g.mode,
          capacity:g.capacity,unit,orders:String(g.root.kept),rows})}>Export trace</Action>
      </div>
    </div>
    <Matrix {...{g,names,lanes,pick}} focus={index}/>
    <div className="wv-key"><span>Request</span><span>Dispatcher</span><small>Number = wave</small>
      {sample&&<small>Presets change the first South requests.</small>}</div>
    <div className="pl-tools wv-heading">
      <div><strong>{names[selected.cell]}</strong>
        <small>{role(selected)} · Turn {selected.turn} · Slot {selected.slot} · Wave {selected.wave}</small></div>
      <div className="pl-buttons">
        <Action disabled={index===0} onClick={()=>pick(index-1)}>Previous</Action>
        <Action disabled={index===rows.length-1} onClick={()=>pick(index+1)}>Next move</Action>
      </div>
    </div>
    <div className="wv-decide">
      <p aria-live="polite">{fmt(selected.used)} of {fmt(g.capacity)} {unit} already assigned in this slot.
        {" "}{fmt(selected.prior)} joint {selected.prior==="1"?"order":"orders"} before this choice.</p>
      <div className="wv-choices" role="group" aria-label="Rehearsal choices">
        {choices.map(c=><SurfaceButton type="button" surface="poolChoice" key={c.lane}
          aria-pressed={selected.lane===c.lane} aria-label={"Choose "+letter(c.lane)} disabled={c.status!=="allowed"}
          onClick={()=>choose(c.lane)}><strong>{letter(c.lane)} · {fmt(c.amount)} {unit}</strong>
          <small data-over={c.status!=="allowed"}>{c.status==="over"?fmt(c.total-g.capacity)+" over limit":
            c.status==="later"?"Future overload":fmt(c.kept)+" joint "+(c.kept==="1"?"order":"orders")}</small>
        </SurfaceButton>)}
      </div>
      {choices.filter(c=>c.status==="later").map(c=><details key={c.lane+"."+index}>
        <summary>Why {letter(c.lane)} is held</summary>
        <Blocked {...{g,names}} prefix={[...rows.slice(0,index).map(m=>m.lane),c.lane]}/>
      </details>)}
      <div className="pl-tools">
        <small>Only tested streams appear. Edits preserve outside requests and recalculate later responses.</small>
        <Action onClick={()=>open(g.tracks[selected.cell].id)}>Inspect sequence</Action>
      </div>
    </div>
  </section>;
}

export function LiveWaves({g,names,unit,open,lanes}:Props&{lanes:History}){
  const live=measure(g,lanes);
  const [chosen,focus]=useState<number>();
  const waiting=g.moves.findIndex(m=>!lanes.has(m.id));
  const index=chosen??(waiting===-1?g.moves.length-1:waiting);
  const m=g.moves[index],lane=lanes.get(m.id);
  const same=g.moves.filter(x=>x.wave===m.wave);
  const slot=live.slots[m.slot-1];
  return <>
    <div className="pl-facts" aria-label="Group reports">
      <div><small>Turns recorded</small><strong>{live.reported} / {live.turns}</strong></div>
      <div><small>Joint orders left</small><strong>{fmt(live.remaining)}</strong></div>
      <div><small>Reported peak</small><strong>{fmt(Math.max(...live.slots.map(s=>s.recorded)))}</strong></div>
      <div><small>Possible peak</small><strong>{fmt(Math.max(...live.slots.map(s=>s.possible)))}</strong></div>
    </div>
    <Matrix {...{g,names,lanes,live}} pick={focus} focus={index}/>
    <div className="wv-key"><span>Request</span><span>Dispatcher</span><small>Number = wave · Dot = open</small></div>
    <div className="pl-tools wv-heading">
      <div><strong>{names[m.cell]} · {lane===undefined?"Open":letter(lane)}</strong>
        <small>{role(m)} · Turn {m.turn} · Slot {m.slot} · Wave {m.wave}</small></div>
      <div className="pl-buttons">
        {waiting>=0&&<Action onClick={()=>focus(undefined)}>First open turn</Action>}
        <Action onClick={()=>open(g.tracks[m.cell].id)}>Inspect sequence</Action>
      </div>
    </div>
    <p className="pl-help">Wave {m.wave} has {same.filter(t=>lanes.has(t.id)).length} of {same.length} reports.
      {" "}Slot {m.slot} has {fmt(slot.recorded)} {unit} reported. The most still possible is {fmt(slot.possible)}.</p>
  </>;
}
