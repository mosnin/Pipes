"use client";

import { useState, type ReactNode } from "react";
import { Action } from "@/components/cloud/ui";
import { type ResponseSpec, type Channel, chooseChannel, defaultResponse, planResponse } from "@/domain/studio/response/spec";
import { describe } from "@/domain/studio/projection";
import { prettyUnit } from "@/domain/studio/evaluate";
import { message, number, useStudio } from "./context";
import { Field, Menu, toggleList, useChoices } from "./controls";

export function Numeric({label,value,change,help}: {label:string; value:number; change:(n:number)=>void; help?:string}) {
  return <Field type="number" required label={label} value={Number.isFinite(value)?value:""}
    onChange={e=>change(e.currentTarget.valueAsNumber)} help={help} />;
}

function Channels({list, set, source, children}: {list: Channel[]; set:(c:Channel[])=>void; source?:boolean; children?:ReactNode}) {
  const {a}=useStudio();
  const label=source?"Source":"Signal";
  const available=useChoices().vars.filter(x=>{
    const v=a.variables.get(x.value)!;
    return source ? v.part.kind==="stock" : v.part.kind!=="constant";
  });
  const free=available.find(v=>!list.some(x=>x.path===v.value));
  function replace(i:number,channel:Channel) { set(list.map((v,j)=>j===i?channel:v)); }
  return <section className="st-block st-list">
    <div className="st-strip"><h3>{source?"Shock sources":"Watched signals"}</h3>
      <small>{list.length} / {source?8:16}</small></div>
    <p>{source?"Each scale is an amount of stock. The test distributes one unit of total disturbance across these sources.":
      "Use a tolerance or meaningful amount for each output. Each deviation is divided by its own scale before combining."}</p>
    {list.map((x,i)=><div className="rp-channel" key={i}>
      <Menu label={label+" "+(i+1)} value={x.path}
        options={available.filter(o=>o.value===x.path || !list.some(v=>v.path===o.value))}
        choose={path=>replace(i,chooseChannel(a,path))}/>
      <Numeric label={label+" "+(i+1)+" scale"+(x.unit&&x.unit!=="1"?" ("+prettyUnit(x.unit)+")":"")} value={x.scale}
        change={scale=>replace(i,{...x,scale})}/>
      <Action aria-label={"Remove "+label.toLowerCase()+" "+(i+1)} disabled={list.length<2}
        onClick={()=>set(list.filter((_,j)=>i!==j))}>Remove</Action>
    </div>)}
    <div className="st-actions">
      <Action disabled={!free || list.length>=(source?8:16)} onClick={()=>free && set([...list,chooseChannel(a,free.value)])}>
        {source?"Add source":"Add signal"}
      </Action>{children}
    </div>
  </section>;
}

type Props = { value:ResponseSpec; run:(s:ResponseSpec)=>void; cancel?:()=>void };
export function ResponseSetup({value,run,cancel}:Props) {
  const {a, exercise}=useStudio();
  const {controls}=useChoices();
  const [s,edit]=useState(value);
  const update=(patch:Partial<ResponseSpec>)=>edit(current=>({...current,...patch}));
  const {start,stop,dt,unit}=a.book.time;
  const next=controls.find(o=>!Object.hasOwn(s.settings,o.value));
  const weights=typeof s.mix==="object"?s.mix:undefined;
  const custom=(sources:Channel[])=>Object.fromEntries(sources.map(x=>[x.path, weights?.[x.path] ?? 1]));
  function sources(inputs:Channel[]) {
    const mix=inputs.length<2?undefined:weights?custom(inputs):s.mix;
    update({inputs,mix});
  }
  function change(key:string, updated?:string, number?:number) {
    const settings={...s.settings};
    delete settings[key];
    if(updated)settings[updated]=number??a.controls.get(updated)!;
    update({settings});
  }
  let warning="", runs=0;
  try {runs=planResponse(a,s).runs;} catch(e){warning=message(e);}
  return <form className="rp-setup" onSubmit={e=>{e.preventDefault();if(!warning)run(s);}}>
    <div className="rp-check">
      {warning?<p role="alert">{warning}</p>:<span>{runs} simulations at steps of {number(dt)} and {number(dt/2)} {unit}</span>}
      <div className="st-actions">
        {cancel && <Action onClick={cancel}>Cancel</Action>}
        <Action onClick={()=>edit(defaultResponse(a,exercise||undefined))}>Reset</Action>
        <Action primary disabled={!!warning} type="submit">Run test</Action>
      </div>
    </div>
    <div className="st-two">
      <div>
        <Channels source list={s.inputs} set={sources}/>
        {s.inputs.length>1 && <section className="st-block st-list">
          <div className="st-strip"><h3>Source mix</h3>
            {toggleList(["Local peak","Least visible","Custom mix"] as const,
              weights?"Custom mix":s.mix?"Least visible":"Local peak",
              v=>update({mix:v==="Custom mix"?custom(s.inputs):v==="Least visible"?"least-visible":undefined}),"Source mix")}
          </div>
          <p>{weights?"Use signed weights. The mix is normalized to length one before applying the scales. A zero leaves that source alone.":
            s.mix?"Test a direction that produces the least signal over the whole window in the local estimate.":
            "Test the strongest local response. If every estimate is zero, test equal changes together."}</p>
          {weights && <div className="rp-mix">
            {s.inputs.map(({path},i)=><Numeric key={path} label={"Weight S"+(i+1)} value={weights[path]}
              change={v=>update({mix:{...weights,[path]:v}})} help={path}/>)}
          </div>}
          <small>Every test replays one mix and its reverse. Other combinations may interact differently.</small>
        </section>}
        <Channels list={s.outputs} set={outputs=>update({outputs})}>
          <Action onClick={()=>update({outputs:s.inputs.map(x=>({...x}))})}>Match sources</Action>
        </Channels>
        <section className="st-block st-list">
          <h3>Operating conditions</h3>
          <p>Overrides apply to every run in this test. The source model stays unchanged.</p>
          {Object.entries(s.settings).map(([key,v],i)=><div className="rp-channel" key={key}>
            <Menu label={"Parameter "+(i+1)} value={key} options={controls.filter(x=>x.value===key || !Object.hasOwn(s.settings,x.value))}
              choose={path=>change(key,path)} />
            <Numeric label={describe(a,key)} value={v} change={n=>update({settings:{...s.settings,[key]:n}})}/>
            <Action aria-label={"Remove "+key} onClick={()=>change(key)}>Remove</Action>
          </div>)}
          <Action disabled={!next || Object.keys(s.settings).length>=32} onClick={()=>next && change("",next.value)}>Add override</Action>
        </section>
      </div>
      <aside className="st-block st-list">
        <h3>Test conditions</h3>
        <Numeric label={"Shock time ("+unit+")"} value={s.at} change={at=>update({at})} help={number(start)+" to "+number(stop)+", step "+number(dt)}/>
        {a.book.scenarios?.length ? <Menu label="Controller scenario"
          options={[{value:"-",label:"None"},...a.book.scenarios.map(x=>({label:x.name,value:x.id}))]}
          value={s.exercise??"-"} choose={v=>update({exercise:v==="-"?undefined:v})}/> : null}
        <Numeric label="Peak limit" value={s.limit} change={limit=>update({limit})} help="Ceiling for the length of the scaled response vector."/>
        <Numeric label="Recovery band" value={s.band} change={band=>update({band})}
          help="The response has to stay below or at this level through the end."/>
        <Numeric label={"Minimum time inside ("+unit+")"} value={s.dwell} change={dwell=>update({dwell})}/>
        <Numeric label="Probe fraction" value={s.probe} change={probe=>update({probe})} help="Try 0.05 for a 5% change in each direction."/>
        <Numeric label="Comparison tolerance" value={s.tolerance} change={tolerance=>update({tolerance})}
          help="A discrepancy above this fraction triggers review. Try 0.02 for 2%."/>
        <p>Changes happen before the controller reads the current state. Delays retain their earlier history.</p>
      </aside>
    </div>
  </form>;
}
