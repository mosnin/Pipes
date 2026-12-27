"use client";

import { useEffect, useMemo, useState } from "react";
import { Action } from "@/components/cloud/ui";
import type { Assembly } from "@/domain/studio/assemble";
import { counterTrials, type CounterSearch, type CounterTrial } from "@/domain/studio/compare-counters";
import { addedCounters, labels } from "@/domain/studio/counter";
import { unprefix, within, type EventCounter } from "@/domain/studio/format";
import type { MemoryPlan } from "@/domain/studio/memory-plan";
import type { Exploration } from "@/domain/studio/states";
import { Menu } from "./controls";
import { message } from "./context";
import "./counter-panel.css";

type Props={
  source:Assembly; g:Exploration; plan?:MemoryPlan; search?:CounterSearch;
  counter?:EventCounter; choose:(v?:EventCounter)=>void; close:()=>void;
};

const label=(c:EventCounter)=>c.mode==="wrap" ? "Repeat every "+c.values : "Stop at "+(c.values-1);
const placement=(c:EventCounter)=>c.definition ? "Each "+c.definition : "Shared";
const inputKey=(c?:EventCounter)=>c ? [c.definition,labels(c).join("~"),c.mode,c.values].join(",") : "";
const description=(c:EventCounter)=>c.mode==="wrap" ? "Returns to zero after "+c.values+" occurrences." :
  "Stays at "+(c.values-1)+" for the rest of the run.";
const sizes=Array.from({length:31},(_,i)=>String(i+2));

export function CounterPanel({source,g,plan,search,counter,choose,close}:Props) {
  const [compare,show]=useState(false);
  const [edit,adjust]=useState(!plan);
  const scenario=source.book.scenarios?.find(s=>s.id===plan?.scenario);
  const locations=addedCounters(source,g.network);
  const visits=plan?.visits ?? [];
  const preview=visits.length>6 ? [...visits.slice(0,4),...visits.slice(-2)] : visits;
  // Trying an individual counter changes the displayed visits but
  // leaves the compared designs intact. Reuse those results until the
  // source, order, requirements, preference or independent check changes.
  const key=compare && search && plan?.proposals.length ? JSON.stringify([plan.proposals,search]) : undefined;
  return <section className="st-block st-list pr-memory" aria-label="Event memory">
    <div className="st-strip">
      <h3>Event memory{plan && " · At least "+plan.minimum+" values"}</h3>
      <div className="st-actions">
        {plan && !!plan.proposals.length && <Action aria-expanded={compare} onClick={()=>show(!compare)}>
          {compare ? "Hide comparison" : "Compare counters"}
        </Action>}
        {(plan || counter) && <Action aria-expanded={edit} onClick={()=>adjust(!edit)}>
          {edit?"Done":counter?"Edit counter":"Custom counter"}
        </Action>}
        {counter && <Action onClick={()=>choose()}>Remove counter</Action>}
        {!plan && !counter && <Action onClick={close}>Cancel</Action>}
      </div>
    </div>
    {plan && <div className="pr-memory-body">
      <div>
        <strong>{scenario?.name ?? plan.scenario}</strong>
        <p>The same state occurs {plan.minimum} times before a checkpoint. If two visits share a memory value, that stretch can repeat forever.</p>
        {counter && <p><strong>{placement(counter)} · {labels(counter).join(" or ")}</strong> · {description(counter)}</p>}
        {!plan.proposals.length && <p>The search found no counter for all required repetitions. Try a custom counter or another service order.</p>}
      </div>
      <table aria-label="Repeated visits">
        <tbody>
          {(["Event","State",...locations.slice(0,6).map(c=>c.owner || "Count")]).map((title,j)=><tr key={j}>
            <th scope="row">{title}</th>
            {preview.map(({at,state},i)=><td key={at} data-skip={visits.length>6 && i===4}>
              {j===0 ? at : j===1 ? "S"+state : g.nodes[state].state[locations[j-2].index]}
            </td>)}
          </tr>)}
        </tbody>
      </table>
    </div>}
    {plan && locations.length>6 && <p>Showing six of {locations.length} counters. Inspect the full state for every count.</p>}
    {!plan && counter && <p><strong>{placement(counter)} · {labels(counter).join(" or ")}</strong> · {description(counter)}</p>}
    {key && <Comparison source={source} query={key} active={counter} choose={choose}/>}
    {edit && <Editor key={inputKey(counter ?? plan?.proposals[0])}
      initial={counter ?? plan?.proposals[0]} source={source} set={c=>{choose(c);adjust(false);}}/>}
  </section>;
}

function Comparison({query,source,active,choose}:{
  query:string;source:Assembly;active?:EventCounter;choose:(c:EventCounter)=>void
}) {
  const request=useMemo(()=>({query,source}),[query,source]);
  const [result,report]=useState<{request:typeof request;trials:CounterTrial[];done:boolean;error?:string}>();
  useEffect(()=>{
    const [proposals,search]:[EventCounter[],CounterSearch]=JSON.parse(request.query);
    const sequence=counterTrials(request.source,proposals,search);
    const trials:CounterTrial[]=[];
    function next() {
      try {
        const {done,value}=sequence.next();
        if(!done) trials.push(value);
        report({request,trials:trials.slice(),done:!!done});
        if(!done) task=window.setTimeout(next,16);
      } catch(e) {report({request,trials:[],error:message(e),done:true});}
    }
    // Yield between independent finite products. A changed request or a
    // closed panel cancels the remaining trials and hides stale results.
    let task=window.setTimeout(next,16);
    return ()=>window.clearTimeout(task);
  },[request]);
  const current=result?.request===request ? result : undefined;
  if(current?.error) return <p role="alert">{current.error}</p>;
  return <div className="pr-designs" aria-busy={!current?.done}>
    <div className="pr-compare-head"><span>Counter</span><span>First</span><span>Return</span>
      <span>Team gap</span><span>Guards</span><span>States</span><span>Review</span></div>
    {current?.trials.map(t=><Trial key={inputKey(t.counter)} t={t} active={active} choose={choose}/>)}
    {!current?.done ? <p role="status">Checking counters…</p> :
      <p>First, return and longest team gap count events. Review includes the selected scenario check.</p>}
  </div>;
}

function Trial({t,active,choose}:{t:CounterTrial;active?:EventCounter;choose:(c:EventCounter)=>void}) {
  const c=t.counter;
  const current=inputKey(active)===inputKey(c);
  const separate=t.copies>1;
  const suffix=c.definition ? " per "+c.definition : c.also ? " shared" : "";
  return <div className="pr-trial" data-active={current}>
    <div>
      <strong>{label(c)}{suffix}</strong>
      <small>{labels(c).join(" or ")} · {separate ? c.values+" values each · "+(c.values**t.copies)+" combinations" : c.values+" values"}</small>
    </div>
    {([["First",t.first],["Return",t.returnWithin],["Team gap",t.longestGap],
      ["Guards",t.guards],["States",t.states]] as const).map(([name,x])=>
      <div key={name}><small>{name}</small>{x ?? "—"}</div>)}
    <div>
      <span data-ok={t.met}>{t.met?"Pass":"Hold"}</span>
      <Action aria-pressed={current} onClick={()=>choose(c)} disabled={current} aria-label={"Try "+label(c)+suffix}>
        {current?"Selected":"Try"}
      </Action>
    </div>
    {t.reason && <p>{t.reason}</p>}
  </div>;
}

function Editor({source,initial,set}:{source:Assembly;initial?:EventCounter;set:(c:EventCounter)=>void}) {
  const options=useMemo(()=>{
    const result=new Map<string,{events:string[];label:string;copies:number}>();
    const n=source.network!;
    for(const s of source.scopes.values()) {
      const key=s.path ? s.definition.id : "";
      if(s.definition.protocol?.counter) continue;
      const prior=result.get(key);
      if(prior) {prior.copies++;continue;}
      const events=new Set(n.exports.get(s.path) ?? []);
      for(const t of n.actions) if(within(t.id,s.path)) events.add(unprefix(t.id,s.path));
      if(events.size) result.set(key,{events:[...events],label:key ? "Each "+s.definition.name : "Shared across system",copies:1});
    }
    return result;
  },[source]);
  const [definition,place]=useState(initial?.definition ?? "");
  const [events,pick]=useState<string[]>(initial ? labels(initial) : []);
  const [values,select]=useState(initial?.values ?? 3);
  const [mode,change]=useState<EventCounter["mode"]>(initial?.mode ?? "wrap");
  const choices=options.get(definition)?.events ?? [];
  const selected=events.length ? events : choices.slice(0,1);
  const [event,...also]=selected;
  if(!options.size) return <p>This model has no events to count.</p>;
  const valid=selected.length>0 && selected.every(id=>choices.includes(id));
  return <div className="st-list">
    <div className="pr-counter-inputs">
      <Menu label="Counter placement" value={definition || "root:"}
        choose={s=>{place(s==="root:"?"":s);pick([]);}}
        options={[...options].map(([key,loc])=>({value:key || "root:",label:loc.label+(key ? " · "+loc.copies : "")}))}/>
      <Menu label="Values" value={String(values)} choose={s=>select(Number(s))} options={sizes}/>
      <Menu label="At the limit" value={mode} choose={s=>change(s as EventCounter["mode"])}
        options={[{label:"Return to zero",value:"wrap"},{label:"Hold final value",value:"saturate"}]}/>
    </div>
    <div className="pr-count-events">
      {selected.map((v,i)=><div key={i}>
        <Menu label={i?"Or event "+(i+1):"Count this event"} value={v} choose={s=>pick(selected.map((x,j)=>j===i?s:x))}
          options={choices.filter(o=>o===v || !selected.includes(o))}/>
        {selected.length>1 && <Action aria-label={"Remove "+v} onClick={()=>pick(selected.filter((_,j)=>j!==i))}>Remove</Action>}
      </div>)}
      {selected.length<8 && choices.some(o=>!selected.includes(o)) &&
        <Action onClick={()=>pick([...selected,choices.find(o=>!selected.includes(o))!])}>Add event</Action>}
    </div>
    <div className="pr-counter-review">
      <p>Starts at zero. Actions that fire together count once. {description({event,mode,values})} The draft changes only after review.</p>
      <Action disabled={!valid} onClick={()=>set({event,values,mode,...(also.length ? {also} : {}),...(definition ? {definition} : {})})}>Test counter</Action>
    </div>
  </div>;
}
