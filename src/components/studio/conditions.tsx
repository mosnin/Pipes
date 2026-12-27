"use client";

import { Action } from "@/components/cloud/ui";
import { Add, Dismiss } from "@/components/ui/icon";
import { Tool, useStudio } from "./context";
import { Field, Menu, useChoices } from "./controls";

export type Condition = {path:string;value:string};
export function rows(value?:Record<string,number>[]) {
  return value?.map((v) => Object.entries(v).map(([path,n]) => ({path,value:String(n)}))) ?? [];
}
export function settings(cases:Condition[][]) {
  return cases.map((entries) => Object.fromEntries(entries.map(({path,value}) => {
    if (!value.trim() || !Number.isFinite(Number(value))) throw new Error("Enter a numeric value for " + path + ".");
    return [path,Number(value)];
  })));
}
export function Conditions({kind,cases,set,axes}:{kind:"Design"|"Reserved";cases:Condition[][];set:(v:Condition[][])=>void;axes:{path:string}[]}) {
  const {a}=useStudio();
  const choices=useChoices().controls;
  const allowed=(row:Condition[]) => choices.filter((c) => !row.some((x) => x.path===c.value) && !axes.some((x) => x.path===c.value));
  function add(row:Condition[]) {
    const path=allowed(row)[0]?.value;
    return path ? [...row,{path,value:String(a.controls.get(path))}] : row;
  }
  function replace(i:number,row:Condition[]) {set(cases.map((old,k) => k===i ? row : old));}
  return <>
    {cases.map((row,i) => <div className="st-axis" key={i}>
      <div className="st-strip"><small>{kind} case {i+1}</small>
        <Tool title={"Remove "+kind.toLowerCase()+" case "+(i+1)} onClick={() => set(cases.filter((_,k) => k!==i))}><Dismiss /></Tool></div>
      {!row.length && <small>Nominal settings</small>}
      {row.map((entry,j) => {
        const update=(next:Condition)=>replace(i,row.map((old,k)=>k===j ? next : old));
        return <div key={j} className="st-list">
          <Menu label={"Condition "+(j+1)} value={entry.path} options={choices.map((c) => ({...c,disabled:c.value!==entry.path &&
            (row.some((x) => x.path===c.value) || axes.some((x)=>x.path===c.value))}))}
            choose={(path) => update({path,value:String(a.controls.get(path))})} />
          <div className="st-strip">
            <Field label={kind+" value "+(i+1)+"."+ (j+1)} type="number" value={entry.value} required
              onChange={(e) => update({...entry,value:e.target.value})} />
            <Tool title={"Remove condition "+(j+1)} onClick={() => replace(i,row.filter((_,k) => k!==j))}><Dismiss /></Tool>
          </div>
        </div>;
      })}
      <Action disabled={row.length>=16 || !allowed(row).length} onClick={() => replace(i,add(row))}><Add />Condition</Action>
    </div>)}
    <Action disabled={cases.length>=32 || !allowed([]).length} onClick={() => set([...cases,add([])])}><Add />{kind} case</Action>
  </>;
}
