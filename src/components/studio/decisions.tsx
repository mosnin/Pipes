"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Action, Progress } from "@/components/cloud/ui";
import type { Assembly } from "@/domain/studio/assemble";
import { commissioning } from "@/domain/studio/decision/bench";
import { assessDecision, analyzeDecision, decision as simulate, type Analysis, type DecisionInput } from "@/domain/studio/decision/simulate";
import { bits } from "@/domain/studio/decision/policy";
import { commonAction, position, type History, type Position } from "@/domain/studio/decision/review";
import { session, measurementBytes, exportDecision, loadDecision, type Session, type RecordFile } from "@/domain/studio/decision/record";
import { describe } from "@/domain/studio/projection";
import { unitOf } from "@/domain/studio/evaluate";
import { Field, Head, Menu, saveFile, toggleList } from "./controls";
import { CheckTabs } from "./checks";
import { useStudio, message, reading } from "./context";
import {DispatchDecision,DispatchButton} from "./decision-dispatch";
import { DecisionSetup } from "./decision-setup";
import { ActionMatrix, CompareSignal, Counterexample, DecisionTree, Tests, credit, names, values } from "./decision-charts";
import "./decisions.css";

function template(a:Assembly) {
  const clock=a.book.time;
  const sample=a.book.root==="compute" && a.controls.has("rack.body.capacity") &&
    a.controls.has("loop.transfer") && a.variables.has("outlet") && a.variables.has("loop.removed") &&
    clock.start===0 && clock.unit==="hour" && clock.stop===2 && clock.dt===.05;
  if(sample)return {sample,seed:commissioning()};
  const path=[...a.variables.values()].find(v=>v.part.kind!=="constant" && v.part.kind!=="cloud")?.path??"";
  const seed:DecisionInput={timeUnit:clock.unit,target:{path,unit:unitOf(a,path),at:clock.stop,min:0,max:1},
    worlds:[{}],actions:[{}],tests:[],budget:3};
  return {sample,seed};
}

const labels={test:"Next measurement",budget:"Budget too low",common:"Common action",outside:"Unexpected reading",unresolved:"No guaranteed action"};
const views=["Intervals","Branches","Actions"] as const;

type Details={data:Analysis;state:Position;record:Session;edit:()=>void};
function Results({data,state,record,edit}:Details) {
  const {a,decide}=useStudio();
  const {spec}=data;
  const {status,steps,node,mask}=state;
  const active=bits(mask);
  const [test,inspect]=useState(node?.probe??state.alternatives[0]?.probe??0);
  const [screen,show]=useState<typeof views[number]>(status==="outside"||status==="common"||!spec.tests.length?"Actions":"Intervals");
  const [raw,type]=useState("");
  const [model,pick]=useState(String(record.synthetic??active[0]));
  const [error,warn]=useState("");
  const proposed=node?.probe;
  const sensor=proposed===undefined?undefined:spec.tests[proposed];
  const value=raw.trim()?Number(raw):undefined;
  function keep(history:History,synthetic?:number) {
    try{
      position(data,history);
      decide({...record,history,synthetic:history.length?synthetic:undefined});
    } catch(e){warn(message(e));}
  }
  function add(measurement?:number,synthetic?:number){
    if(proposed===undefined||status!=="test")return;
    if(measurement===undefined || !Number.isFinite(measurement)){warn("Enter a finite reading.");return;}
    keep([...record.history,[proposed,measurement]],synthetic);
  }
  function sample() {
    if(proposed===undefined)return;
    const i=Number(model);
    add(data.signals[i][proposed].fine,i);
  }
  const free=status!=="common"&&status!=="outside";
  return <div className="dm-content">
    <div className="dm-totals">
      <div><small>Possible models</small><strong>{active.length} / {spec.worlds.length}</strong></div>
      <div><small>Adaptive cost</small><strong>{node?.cost??"–"}</strong></div>
      <div><small>Fixed cost</small><strong>{state.fixed?.cost??"–"}</strong></div>
      <div><small>Credits left</small><strong>{state.left} / {spec.budget}</strong></div>
    </div>
    <div className="st-two dm-layout">
      <div>
        <div className="st-block st-list">
          {free && <div className="st-strip">{toggleList(views,screen,show,"Decision views")}
            <small>{data.runs} simulations</small></div>}
          {!free || screen==="Actions"?<ActionMatrix data={data} mask={mask}/>:
            screen==="Branches"?<DecisionTree data={data} mask={mask}/>:
              <CompareSignal data={data} state={state} test={test} select={inspect} value={value}/>}
        </div>
        {free && <Tests data={data} state={state} index={test} select={i=>{inspect(i);show("Intervals");}}/>}
        <Counterexample data={data} state={state}/>
        <div className="st-block st-list">
          <div className="st-strip"><h3>Model assumptions</h3><small>Values replace installed controls</small></div>
          {spec.worlds.map((item,k)=><div className="st-result" key={k} data-muted={!active.includes(k)}>
            <strong>M{k+1}</strong><span>{values(item)}</span>
          </div>)}
        </div>
      </div>
      <aside className="st-block st-list dm-aside" aria-label="Measurement decision">
        <div className="st-strip"><h3 data-state={status==="common"?"pass":status==="test"?"":"hold"}>{labels[status]}</h3>
          {sensor && <span>{credit(sensor.cost)}</span>}</div>
        {status==="test" && sensor && proposed!==undefined && <>
          <div className="dm-request">
            <strong>T{proposed+1} · {describe(a,sensor.path)}</strong>
            <small>At {reading(sensor.at,spec.timeUnit)} · ± {reading(sensor.tolerance,sensor.unit)}</small>
            <small>{values(sensor.settings)}</small>
          </div>
          <p>Start a separate trial from the original state for each test.</p>
          {record.synthetic===undefined && <form className="st-list" onSubmit={e=>{e.preventDefault();add(value);}}>
            <Field label={"Observed value · T"+(proposed+1)+" · "+(sensor.unit||"unitless")} type="number" value={raw} required onChange={e=>type(e.target.value)}/>
            <Action primary type="submit">Record reading</Action>
          </form>}
          {(record.synthetic!==undefined || !steps.length)&&<div className="dm-sim st-list">
            {record.synthetic===undefined?<Menu label="Simulate a model" value={model}
              options={active.map(k=>({value:String(k),label:"M"+(k+1)+" · "+values(spec.worlds[k])}))} choose={pick}/>:
              <strong>Synthetic trial · M{record.synthetic+1}</strong>}
            <Action onClick={sample}>Simulate reading</Action>
          </div>}
        </>}
        {status==="common" && node && <>
          <p>Every remaining model admits {names(node.actions,"A")}. No more tests are required for this comparison.</p>
          {bits(node.actions).map(k=><div className="dm-request" key={k}><strong>A{k+1}</strong><small>{values(spec.actions[k])}</small></div>)}
        </>}
        {status==="budget" && <><p>At least {credit(node!.cost!)} are needed to guarantee an action. {credit(state.left)} available. Review the budget or change the tests.</p>
          <Action onClick={edit}>Change budget</Action></>}
        {status==="outside" && <p>No candidate explains this history. Check the units, starting conditions and assumptions before making a decision.</p>}
        {status==="unresolved" && <p>{state.conflict && names(state.conflict.states)} cannot be resolved with the available tests. Inspect the action table and revise the options or measurements.</p>}
        {error && <p role="alert">{error}</p>}
        {steps.length>0 && <>
          <div className="st-strip">
            <h3>{record.synthetic!==undefined?"Synthetic readings":record.imported?"Imported readings":"Recorded readings"}</h3>
            <small>{state.spent} spent</small>
          </div>
          {steps.map(({test,value,mask},k)=><div key={k} className="st-result">
            <div>T{test+1} · {reading(value,spec.tests[test].unit)}<small>{names(mask)}</small></div>
            <span>{credit(spec.tests[test].cost)}</span>
          </div>)}
          <div className="st-actions"><Action key="undo" onClick={()=>keep(record.history.slice(0,-1),record.synthetic)}>Undo reading</Action>
            {steps.length>1 && <Action onClick={()=>keep([])}>Reset readings</Action>}</div>
        </>}
        {state.fixed && !!state.fixed.probes.length && <p>A fixed plan needs {state.fixed.probes.map(k=>"T"+(k+1)).join(", ")}.
          {" "}The adaptive plan uses up to {node?.steps} {node?.steps===1?"test":"tests"}.</p>}
        {!!mask && <div className="st-list"><Action onClick={()=>saveFile("fabric1-common-action.json",JSON.stringify(commonAction(data,mask),null,2))}>
          Export for Information Pro</Action>
          <small>Check the current action intersection independently. The file contains model and action numbers only.</small></div>}
        <small>Costs bound the remaining measurements in this model. Review the assumptions before acting. No controls change here.</small>
      </aside>
    </div>
  </div>;
}

function Panel({record,edit}:{record:Session;edit:()=>void}) {
  const data=useMemo(()=>analyzeDecision(record.data),[record.data]);
  const state=useMemo(()=>position(data,record.history),[data,record.history]);
  return <Results data={data} state={state} record={record} edit={edit}
    key={JSON.stringify([record.history,record.synthetic])}/>;
}

export function Decisions(){
  const {a,decision,decide,study,notify}=useStudio();
  const [{seed,sample}]=useState(()=>template(a));
  const [initial]=useState(()=>{
    if(sample && !decision && !study?.fit && a.work<10000) {
      try{return session(simulate(a,seed));}catch{return undefined;}
    }
  });
  const [editing,edit]=useState(false);
  const [dispatch,setup]=useState(false);
  const [busy,progress]=useState<{index:number;total:number}>();
  const cancel=useRef(false);
  const file=useRef<HTMLInputElement>(null);
  const scroll=useRef<HTMLDivElement>(null);
  const record=decision??initial;
  const result=record && !editing && !busy?record:undefined;
  const target=result?.data.spec.target;
  useEffect(()=>{cancel.current=false;return ()=>{cancel.current=true;};},[]);
  async function run(spec:unknown,input?:RecordFile){
    if(busy)return;
    cancel.current=false;notify("");
    try{
      const work=assessDecision(a,spec);
      for(let step=work.next();!cancel.current;step=work.next()){
        if(step.done){
          decide(session(step.value,input));edit(false);setup(false);
          if(input)notify("Recomputed from the file. Check the origin of imported readings.");
          requestAnimationFrame(()=>scroll.current?.scrollTo({top:0}));
          break;
        }
        if(step.value.index%8===2){
          progress(step.value);
          await new Promise<void>(yes=>setTimeout(yes,0));
        }
      }
    }catch(e){notify(message(e),true);}
    finally{progress(undefined);}
  }
  async function load(input?:File) {
    if(!input)return;
    try{
      if(input.size>measurementBytes)throw Error("Choose a smaller decision file.");
      const next=await loadDecision(a,await input.text());
      if(!cancel.current)await run(next.spec,next);
    }catch(e){notify(message(e),true);}
  }
  async function save(){
    if(!result)return;
    try {saveFile("fabric1-measurements.json",JSON.stringify(await exportDecision(a,result),null,2));}
    catch(e){notify(message(e),true);}
  }
  return <div ref={scroll} className="st-scroll dm">
    <CheckTabs/>
    <Head title={"Measurement plan · "+a.root.name} detail={target?
      "Target "+describe(a,target.path)+" between "+reading(target.min,target.unit)+" and "+reading(target.max,target.unit)+" at "+reading(target.at,a.book.time.unit)+".":
      "Choose which measurements are worth taking before committing to an action."}>
      {busy?<><Progress label="Testing models" value={busy.index} total={busy.total}/><Action onClick={()=>{cancel.current=true;}}>Stop</Action></>:<>
        <input ref={file} type="file" hidden accept=".json" aria-label="Choose decision file" onChange={e=>{void load(e.target.files?.[0]);e.target.value="";}}/>
        <Action onClick={()=>file.current?.click()}>Replay file</Action>
        {result?<><Action onClick={save}>Export plan</Action><Action key="edit" onClick={()=>{setup(false);edit(true);}}>Edit plan</Action>
          <DispatchButton open={dispatch} toggle={()=>setup(!dispatch)}/></>:
          <>{record && <Action key="cancel" onClick={()=>edit(false)}>Cancel</Action>}
            <Action key="submit" primary type="submit" form="dm-plan">Plan tests</Action></>}
      </>}
    </Head>
    {result && dispatch && <DispatchDecision spec={result.data.spec} readings={result.history.length}/>}
    {result?<Panel record={result} edit={()=>edit(true)}/>:<DecisionSetup seed={record?.data.spec??seed} run={run} busy={!!busy}/>}
  </div>;
}
