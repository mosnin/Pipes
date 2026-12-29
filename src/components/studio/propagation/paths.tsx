"use client";
import {useRef,useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {Action} from "@/components/cloud/ui";
import {effects} from "@/domain/studio/propagation/detail";
import {useSize} from "../context";
import {Menu,toggleList} from "../controls";
import {Pages} from "../merge/shared";
import {human,num,position,show,type Controls} from "./format";

const separate=(s:string)=>s.split(".").map((name,i)=><span key={i}>{i>0&&<>.<wbr/></>}{name}</span>);
const layers=["Contribution","Direct rate","Signed gain"] as const;
type Layer=typeof layers[number];
function Links({p,id,pick,exact}:Controls){
  const [layer,set]=useState<Layer>("Contribution");
  const [first,move]=useState(0);
  const ref=useRef<HTMLDivElement>(null);
  const {w}=useSize(ref);
  const per=Math.max(2,Math.min(6,Math.floor((w-110)/100)));
  const offset=per*Math.floor(first/per);
  const window=p.coordinates.slice(offset,offset+per);
  const size=p.coordinates.length;
  const levels=layer==="Contribution"?p.comparison:layer==="Direct rate"?p.matrix:p.signed;
  const sources=p.env.states;
  return <div className="st-block" ref={ref}>
    <div className="pg-line">
      <h3>From column to row</h3>
      {toggleList(layers,layer,set,"Transfer measure")}
    </div>
    <p>{layer==="Contribution"?"Each row adds to the state bound, including indirect paths and all returns. Shading shows share of that bound.":
      layer==="Direct rate"?"A cell gives the direct change in the rate of the row per unit of the column.":
      "Each cell gives the signed equilibrium change per unit of constant rate. Returns and cancellations are included."}</p>
    {size>per&&<div className="pg-line">
      <span>Sources {offset+1}–{offset+window.length} of {size}</span>
      <div className="st-actions">
        <Action disabled={!offset} onClick={()=>move(offset-per)}>Earlier</Action>
        <Action disabled={offset+per>=size} onClick={()=>move(offset+per)}>Later</Action>
      </div>
    </div>}
    <Pages rows={p.coordinates} unit="destinations" show={list=><div className="pg-grid">
      <table aria-label={layer+" matrix"}><thead><tr>
        <th scope="col">To ↓</th>
        {window.map(({id:i})=><th scope="col" key={i}>{separate(position(p,i))}</th>)}
      </tr></thead><tbody>
        {list.map(({id:i})=>{
          const on=layer==="Contribution";
          const row=on?effects(p,i):undefined;
          const max=on?num(sources[i].high):Math.max(...levels[i].map(x=>Math.abs(num(x))));
          return <tr key={i} aria-current={id===i?"true":undefined}>
            <th scope="row"><SurfaceButton aria-pressed={id===i} onClick={()=>pick(i)}>{separate(position(p,i))}</SurfaceButton></th>
            {window.map(({id:j})=>{
              const text=row?row[j].contribution:levels[i][j],x=num(text);
              const pct=max?Math.abs(x)/max*24:0;
              return <td key={j} title={text} style={{background:"color-mix(in srgb, var("+(x<0?"--caution-text":"--info-text")+") "+pct+"%, transparent)"}}>
                {show(text,exact)}
              </td>;
            })}
          </tr>;
        })}
      </tbody></table>
    </div>}/>
  </div>;
}
export function Paths(c:Controls){
  const {p,id,pick,exact,jump}=c;
  const row=p.env.states[id],v=p.coordinates[id];
  const list=effects(p,id).sort((a,b)=>num(b.contribution)-num(a.contribution));
  return <>
    <div className="st-block">
      <div className="pg-line">
        <Menu label="Receiving state" value={String(id)} choose={v=>pick(Number(v))}
          options={p.coordinates.map(v=>({value:String(v.id),label:position(p,v.id)}))}/>
        <Action onClick={()=>jump("Response")}>See response</Action>
      </div>
      <div className="pg-stats">
        <div><small>Drain / {p.unit}</small><b>{show(row.drain,exact)}</b></div>
        <div><small>Return / {p.unit}</small><b>{show(row.back,exact)}</b></div>
        <div><small>Return fraction</small><b>{exact?row.returned:human(100*num(row.returned),4)+"%"}</b></div>
        <div><small>Amplification</small><b>{show(row.multiplier,exact)} ×</b></div>
      </div>
      <p>Returns are measured on the absolute comparison network. Amplification compares this state’s own response with its return paths cut.</p>
    </div>
    <div className="st-block">
      <h3>Sources of {show(row.high,exact)} {v.unit}</h3>
      <p>Each contribution uses the full rate bound. Apply all listed signed rates together to approach {show(row.floor,exact)} {v.unit} at this state.</p>
      <Pages rows={list} unit="sources" show={values=>values.map(x=><div key={x.id} className="pg-source">
        <div><b>{position(p,x.id)}</b><small>Signed rate {show(x.forcing,exact)} {p.coordinates[x.id].unit}/{p.unit}</small></div>
        <div className="pg-level"><span style={{width:(num(row.high)?100*num(x.contribution)/num(row.high):0)+"%"}}/></div>
        <div><b>{show(x.contribution,exact)}</b><small>Gain {show(x.comparison,exact)}</small></div>
      </div>)}/>
    </div>
    <Links {...c}/>
  </>;
}
