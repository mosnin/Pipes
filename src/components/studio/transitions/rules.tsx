"use client";

import { useState } from "react";
import { prettyUnit } from "@/domain/studio/evaluate";
import { Action } from "@/components/cloud/ui";
import type { Quote } from "@/domain/studio/contributions/model";
import type { Config } from "./config";
import { Field, Menu, saveFile } from "../controls";
import { number, readings, useStudio } from "../context";

const relations={before:"Must finish before",apart:"Keep separate from"} as const;
type Kind=keyof typeof relations;
type Pair=[string,string];

export function Rules({c,set,quote,error,plan,save}:{
  c:Config;set:(v:Config)=>void;quote:Quote;error?:string;plan:()=>void;save?:string;
}){
  const {a}=useStudio();
  const list=quote.changes.map(x=>x.path);
  const [from,start]=useState(""),[to,end]=useState(""),[kind,relation]=useState<Kind>("before");
  const first=list.includes(from)?from:list[0];
  const options=list.filter(p=>p!==first);
  const second=options.includes(to)?to:options[0];
  const edit=(patch:Partial<Config>)=>set({...c,...patch});
  const add=()=>{
    const pair:Pair=[first,second];
    edit({[kind]:c[kind].concat([pair])});
  };
  const spec=quote.spec;
  const same=!!second&&c[kind].some(([l,r])=>l===first&&r===second||kind==="apart"&&l===second&&r===first);
  const required=quote.changes.reduce((sum,t)=>sum+Number(c.workers[t.path]??1),0);
  return <div className="cc-layout">
    <div>
      <div className="cc-controls">
        <Menu label="Required result" value={c.direction} choose={v=>edit({direction:v as Config["direction"]})}
          options={[{label:"At least",value:"minimum"},{label:"At most",value:"maximum"}]}/>
        <Field label="Limit" value={c.bound} type="number" onChange={e=>edit({bound:e.target.value})}/>
        <Field label="Available agents" type="number" value={c.agents} min={1} max={64} step={1}
          onChange={e=>edit({agents:e.target.value})}/>
        <Field label="Maximum rounds" type="number" value={c.rounds} min={1} max={64} step={1}
          placeholder={String(list.length)} onChange={e=>edit({rounds:e.target.value})}/>
        <Menu label="Priority" value={c.goal} choose={v=>edit({goal:v as Config["goal"]})}
          options={[{label:"Fewest rounds",value:"fastest"},{label:"Largest margin",value:"reserve"}]}/>
        <div className="cc-caption">
          <span>{readings[spec.reading]} · {a.variables.get(spec.target)?.part.name}</span><code>{spec.target}</code>
        </div>
      </div>
      <div className="cc-bordered cc-caption">
        <h3>Ordering</h3>
        <span>A prerequisite needs a completed review in an earlier round. Separation allows either order.</span>
      </div>
      {list.length>1&&<div className="cc-controls">
        <Menu label="First change" value={first} options={list} choose={start}/>
        <Menu label="Relationship" value={kind} options={Object.entries(relations).map(([value,label])=>({value,label}))}
          choose={v=>relation(v as Kind)}/>
        <Menu label="Second change" value={second} options={options} choose={end}/>
        <div><Action onClick={add} disabled={same||!second}>Add rule</Action></div>
      </div>}
      {(["before","apart"] as const).map(type=>c[type].map(([l,r],i)=><div key={type+i} className="cc-add">
        <div><code>{l}</code>{relations[type]}<code>{r}</code></div>
        <Action aria-label={"Remove rule "+l+" "+type+" "+r}
          onClick={()=>edit({[type]:c[type].filter((_,n)=>n!==i)})}>Remove</Action>
      </div>))}
      <div className="cc-bordered cc-caption">
        <h3>People or agents per change</h3>
        <span>Each participant can work on one setting per round. Allow an independent reviewer outside this pool.</span>
      </div>
      {quote.changes.map(x=><div className="cc-controls handoff-crew" key={x.path}>
        <div className="cc-caption"><code>{x.path}</code>
          <span>{number(x.from)} → {number(x.to)} {prettyUnit(x.unit)}</span></div>
        <Field label={"Team for "+x.path} type="number" value={c.workers[x.path]??"1"} min={1} max={64} step={1}
          onChange={e=>edit({workers:{...c.workers,[x.path]:e.target.value}})}/>
      </div>)}
    </div>
    <aside className="cc-notes">
      <h3>Plan a transition</h3>
      <dl>
        <dt>Settings</dt><dd>{list.length}</dd>
        <dt>Agent assignments</dt><dd>{number(required)}</dd>
        <dt>Configurations</dt><dd>{number(quote.cases)}</dd>
        <dt>Simulations</dt><dd>{number(quote.calls)}</dd>
      </dl>
      {error&&<p role="alert">{error}</p>}
      <div className="cc-flex">
        <Action primary disabled={!save} onClick={plan}>Find plan</Action>
        <Action disabled={!save} onClick={()=>save&&saveFile("round-rules.json",save)}>Export rules</Action>
      </div>
      <p>Each group can finish in any order. Every partial completion must meet the limit and all existing checks on both runs.</p>
      <p>{c.goal==="fastest"?"Choose the fewest rounds that pass. Break ties with the best worst reading.":"Make the weakest reading as good as possible. Break ties with fewer rounds."}</p>
      <p>Each case starts at the beginning of the simulation. Use a time study for changes that carry physical state between rounds.</p>
    </aside>
  </div>;
}
