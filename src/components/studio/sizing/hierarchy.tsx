"use client";
import {SurfaceButton} from "@/components/ui/button";
import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {ChevronRight} from "@/components/ui/icon";
import {within,type Field,type Policy,type Rule} from "@/domain/studio/sizing/policy";
import type {Boundary,Summary} from "@/domain/studio/sizing/solve";
import type {Observation,Witness} from "@/domain/studio/sizing/inspect";
import {count} from "./config";

const parent=(path:string)=>path.split(".").slice(0,-1).join(".");
const depth=(path:string)=>path?path.split(".").length:0;
const order=new Intl.Collator("en",{numeric:true});
export const target=(r:Pick<Rule,"min"|"max">)=>
  r.min!==undefined&&r.max!==undefined?count(r.min)+"–"+count(r.max):
    r.min!==undefined?"≥ "+count(r.min):r.max!==undefined?"≤ "+count(r.max):"";
const amount=(v:number,field:Field)=>count(v)+" "+field.unit;

function Children({rows,field,column}:{rows:Observation[];field:Field;column:number}){
  if(!rows.length||rows.length>12||rows.some(c=>c.choice===undefined))return null;
  return <span className="sz-children" aria-label={field.id+" by position"}>
    {rows.map(row=><span key={row.path} data-new={row.choice!==0} title={row.path+" · "+row.label}>
      <span className="sr-only">{row.name} </span>{count(row.values[column])}
    </span>)}
  </span>;
}

function Balance({row,field,index,rule,meaning}:{row:Observation;field:Field;index:number;rule?:Rule;meaning?:string}){
  const value=row.values[index];
  const limit=rule?target(rule):"";
  return <span className="sz-value" data-fail={!within(value,rule)} data-field={field.id}>
    <span className="sz-mobile">{meaning??field.id} </span><span data-amount={value}>{amount(value,field)}</span>
    {meaning&&<small className="sz-desktop">{meaning}</small>}{!!limit&&<small>{limit}</small>}
  </span>;
}
type Props={current:Witness;summary:Summary;policy:Policy;inspect:(path:string)=>void};
export function Hierarchy({current,summary,policy,inspect}:Props) {
  const rows=new Map(current.rows.map(row=>[row.path,row]));
  const children=new Map<string,Observation[]>();
  for(const row of current.rows)if(row.path){
    const key=parent(row.path);
    const list=children.get(key)??[];
    list.push(row);children.set(key,list);
  }
  for(const list of children.values())list.sort((a,b)=>order.compare(a.path,b.path));
  const fields=policy.fields;
  const [column,pick]=useState(0);
  const [expanded,fold]=useState<string[]>([]);
  const [detail,peek]=useState<string>();
  const limits=new Map(summary.boundaries.map(b=>[b.path,b]));
  const visible=fields.length<=2?fields:[fields[column]];
  const selected=detail===undefined?undefined:rows.get(detail);
  const rule=(path:string,id:string)=>policy.rules.find(r=>r.path===path&&r.field===id);
  function meaning(path:string,id:string){
    if(path)return;
    const rules=policy.rules.filter(r=>r.field===id);
    const op=rule(path,id)?.combine;
    const noun=rules.some(r=>r.export==="surplus")?"reserve":rules.some(r=>r.export==="slack")?"slack":"";
    if(noun)return (op==="min"?"Min ":op==="max"?"Max ":"")+noun;
  }
  function renderRow(row:Observation) {
    const {path,name,choice,option,local}=row;
    const level=depth(path);
    const list=children.get(path)??[];
    const open=!path||expanded.includes(path);
    const boundary=limits.get(path)!;
    const cost=<span className="sz-cost"><span className="sz-mobile">Cost </span>{count(row.cost)}</span>;
    const title=!path?"System total":name;
    return <div key={path} className="sz-branch" data-level={level} data-path={path}>
      <SurfaceButton surface="studioBoundary" type="button" data-open={open}
        style={{"--indent":Math.min(6,Math.max(0,level-1))} as React.CSSProperties}
        aria-label={list.length&&path?(open?"Collapse ":"Expand ")+name:"Inspect "+(path||"total")}
        aria-expanded={list.length&&path?open:undefined}
        onClick={()=>{
          if(list.length&&path)fold(open?expanded.filter(k=>k!==path):[...expanded,path]);
          else peek(path);
        }}>
        <span className="sz-name">
          {list.length>0&&path&&<ChevronRight aria-hidden="true"/>}
          <span><strong data-fail={!local}>{title}</strong>
            {choice!==undefined?<small>{row.label}{option?"":" · Installed"}</small>:path?
              <small>{list.length} positions · {count(boundary.feasible)} feasible</small>:
              <small>{row.changes} changes · {row.accepted?"Within limits":"Review required"}</small>}
          </span>
        </span>
        {visible.map(field=><Balance key={field.id} field={field} row={row} index={fields.indexOf(field)}
          rule={rule(path,field.id)} meaning={meaning(path,field.id)}/>)}
        {cost}
        {!open&&<Children rows={list} field={fields[column]} column={column}/>}
      </SurfaceButton>
      {open&&list.map(renderRow)}
    </div>;
  }
  return <>
    <div className="st-strip sz-tree-tools">
      <h3>Allocation</h3>
      {fields.length>1&&<div className="sz-inline">{fields.map((f,i)=><SurfaceButton key={f.id} type="button" aria-pressed={column===i} aria-label={"Show "+f.id}
        onClick={()=>pick(i)}>{f.id.charAt(0).toUpperCase()+f.id.slice(1)}</SurfaceButton>)}</div>}
      <Action onClick={()=>fold(expanded.length?[]:Array.from(children.keys()).filter(Boolean))}>
        {expanded.length?"Collapse all":"Expand all"}
      </Action>
    </div>
    <div className="sz-grid" data-columns={visible.length}>
      <div className="sz-labels"><span>System</span>{visible.map(f=><span key={f.id}>{f.id}</span>)}<span>Cost</span></div>
      {renderRow(rows.get("")!)}
    </div>
    {selected&&<Detail key={selected.path} row={selected} b={limits.get(selected.path)!} fields={fields}
      inspect={inspect} close={()=>peek(undefined)}/>}
    {!selected&&<small className="sz-hint">Open a group to inspect its positions. Values below each total show local limits.
      {fields.length>1?" Switch fields to compare the units inside each group.":""}</small>}
  </>;
}
function Detail({row,b,fields,inspect,close}:{
  row:Observation;b:Boundary;fields:Field[];inspect:(path:string)=>void;close:()=>void
}){
  return <div className="sz-inside st-list">
    <div className="st-strip"><h3>{row.path||"Whole system"}</h3><Action onClick={close}>Close</Action></div>
    {row.label&&<p>{row.label} · {row.option||"Installed"}</p>}
    {fields.map((field,i)=><div className="st-result" key={field.id}>
      <span>{field.id}</span>
      <span>{amount(row.values[i],field)}{row.output[i]!==row.values[i]?" → "+amount(row.output[i],field):""}</span>
    </div>)}
    <p>{count(b.feasible)} of {count(b.domain)} configurations pass at this boundary.</p>
    {b.limits.length>0&&<Action onClick={()=>inspect(row.path)}>Inspect limits</Action>}
  </div>;
}
