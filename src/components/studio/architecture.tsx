"use client";

import { useMemo, useState } from "react";
import { Action, Progress, InputGroup } from "@/components/cloud/ui";
import { Textarea } from "@/components/ui/input";
import { AxisEditor,parseAxes } from "./joint/axes";
import { jointAxes } from "@/domain/studio/architecture/joint";
import { craneSearch } from "@/domain/studio/examples/crane-search";
import { placementSpace, type Synthesis } from "@/domain/studio/architecture/space";
import { within, type Family } from "@/domain/studio/format";
import { studySchema, type Progress as Turn, type StudyInput } from "@/domain/studio/study";
import { message, number, useStudio } from "./context";
import { Conditions, rows, settings } from "./conditions";
import { Field, Head, Menu } from "./controls";
import { AlternativeLibrary, LibraryTable, implementationName } from "./architecture-library";
import { DesignResults } from "./architecture-results";
import { chance } from "./fault-graph";
import { Motion,hasMotion } from "./joint/motion";
import "./architecture.css";
import "./joint/joint.css";

type Props={start:(spec:StudyInput)=>Promise<boolean>;progress?:Turn;stop:()=>void};
export function Architecture({progress,stop,start}:Props) {
  const {a,study,change}=useStudio();
  const [editing,edit]=useState(false);
  const [configuring,adjust]=useState(false);
  const result=study?.search?study:undefined;
  const family=a.book.family;
  const busy=!!progress;
  const reset=(editNow:boolean)=>{edit(editNow);adjust(false);};
  if(editing) return <AlternativeLibrary close={()=>reset(false)}/>;
  if(!family?.slots.length) return <>
    <Head title="Architecture search" detail="Compare different implementations of a subsystem under one set of requirements.">
      <Action primary onClick={()=>edit(true)}>Set up alternatives</Action>
    </Head>
    <div className="st-two arch-grid">
      <div className="st-block st-list">
        <h3>{a.root.name}</h3>
        <p>Choose a position inside your system. Add components with matching input and output ports from a saved version, a mounted branch or a system file.</p>
        <p>Fabric1 tests the installed design first. Every other design keeps the measurement requirements, state rules and resource limits. Reserve conditions to check a selection before adopting it.</p>
        {!a.root.children.size && <Action onClick={()=>change("Build")}>Add a subsystem</Action>}
      </div>
      <aside className="st-block st-list"><h3>Available positions</h3>
        {[...a.scopes.values()].slice(1,13).map(s=><div className="st-result" key={s.path}>
          <div>{s.name}<small>{s.path}</small></div><span>{s.ports.length} ports</span>
        </div>)}
        {!a.root.children.size && <p>The root has no subsystem positions yet.</p>}
      </aside>
    </div>
  </>;
  const compare=!!result && !configuring && !busy;
  return <div className="arch">
    <Head title={"Architecture · "+a.root.name} detail={compare ?
      (result.spec.validation.length?"Only the selected design and baseline run on reserved conditions.":"Screening only. No reserved cases were supplied.") :
      "Compare replacements and settings together. Every design runs at two time steps."}>
      {!progress&&<Action onClick={()=>change("Sweep")}>Group search</Action>}
      {progress?<><Progress value={progress.index} total={progress.total} label={progress.phase}/><Action onClick={stop}>Stop</Action></>:
        compare?<><Action onClick={()=>adjust(true)}>Configure search</Action>
          <Action onClick={()=>change("Experiment")}>Decision log</Action><Action onClick={()=>change("Evidence")}>Evidence</Action></>:
        <>{!!result && <Action onClick={()=>adjust(false)}>View results</Action>}
          <Action onClick={()=>edit(true)}>Edit alternatives</Action>
          <Action primary type="submit" form="architecture-query">Search designs</Action></>}
    </Head>
    {compare ? <DesignResults data={result} family={family}/> :
      <DesignSetup start={async s=>{if(await start(s))adjust(false);}} family={family} disabled={busy}/>}
  </div>;
}

export function DesignSetup({start,family,disabled,group}:{start:(spec:StudyInput)=>Promise<void>;family:Family;disabled:boolean;group?:StudyInput}) {
  const {a,study,exercise,notify}=useStudio();
  const demo=a.book.root==="district" && a.controls.has("peak") && a.goals[3]?.variable==="minimum";
  const crane=a.book.root==="crane"&&a.goals[0]?.variable==="error"&&a.controls.has("gain")&&a.controls.has("payload")&&a.controls.has("length");
  const seed:StudyInput=group??(study?.search ? study.spec : crane?craneSearch:demo ? {
    synthesis:{priority:"cost",budget:15,trials:60,seed:33731},objective:{reading:3,direction:"max"},
    design:[{peak:61}],validation:[{peak:63}]
  } : {synthesis:{trials:20},exercise:exercise||undefined});
  const [budget,cost]=useState(String(seed.synthesis?.budget??""));
  const [count,limit]=useState(String(seed.synthesis?.trials??20));
  const [priority,prefer]=useState<Synthesis["priority"]>(seed.synthesis?.priority??"cost");
  const [reading,metric]=useState(seed.objective?String(seed.objective.reading):"");
  const [direction,choose]=useState(seed.objective?.direction??"max");
  const [random,rng]=useState(String(seed.synthesis?.seed??33731));
  const [tolerance,drift]=useState(String(100*(seed.maxDrift??.01)));
  const [protocol,activate]=useState(seed.exercise??"");
  const [training,train]=useState(()=>rows(seed.design??[{}]));
  const [reserve,hold]=useState(()=>rows(seed.validation));
  const [tuning,tune]=useState(()=>(seed.axes??[]).map(axis=>({path:axis.path,text:axis.values.join(", ")})));
  const [raw,edit]=useState<string>();
  const [position,pick]=useState(family.slots[0].path);
  const current=family.slots.find(v=>v.path===position)??family.slots[0];
  const axes=[...a.controls.keys()].filter(key=>family.slots.some(s=>within(key,s.path))||tuning.some(t=>t.path===key)).map(path=>({path}));
  const space=useMemo(()=>{
    if(budget!=="" && (!/^\d+$/.test(budget)||Number(budget)>32e9)) return {issue:"Choose a whole-number budget."};
    try{
      const dimensions=jointAxes(a,parseAxes(tuning),[]);
      return {value:placementSpace(family,budget===""?undefined:Number(budget),dimensions)};
    }
    catch(e){return {issue:message(e)};}
  },[family,budget,tuning,a]);
  const trials=space.value?Math.min(Number(count),Number(space.value.affordable)):0;
  const runs=trials*Math.max(1,training.length)*2+Math.min(2,trials)*reserve.length*2;
  function request():StudyInput {
    if(!count || !random || !tolerance) throw Error("Provide the trial limit, random seed and numerical tolerance.");
    return {
      ...(tuning.length?{axes:parseAxes(tuning)}:{}),
      synthesis:{priority,budget:budget===""?undefined:Number(budget),trials:group?undefined:Number(count),seed:Number(random)},
      paired:true,finer:true,maxDrift:Number(tolerance)/100,exercise:protocol||undefined,
      maxEventShift:protocol?seed.maxEventShift:undefined,
      objective:reading?{reading:Number(reading),direction}:undefined,
      design:training.length?settings(training):[{}],validation:settings(reserve)
    };
  }
  const failed=space.issue || (group?"":trials<2?"Allow at least two affordable designs.":runs>128?"Reduce the trial limit or number of conditions to stay within 128 runs.":"");
  return <div className="st-two arch-grid">
    <div>
      <div className="arch-counts">
        <div><small>Positions</small><strong>{family.slots.length}</strong></div>
        <div><small>Possible</small><strong>{String(space.value?.total??"–")}</strong></div>
        <div><small>Affordable</small><strong>{String(space.value?.affordable??"–")}</strong></div>
        {group?<div><small>Settings</small><strong>{tuning.length}</strong></div>:<div><small>Runs at most</small><strong>{Number.isInteger(runs)?runs:"–"}</strong></div>}
      </div>
      {hasMotion(a)&&<Motion/>}
      <div className="st-block st-list">
        <div className="st-strip"><h3>Implementation choices</h3><small>Select a position</small></div>
        <LibraryTable family={family} active={current.path} select={pick}/>
        <small>The installed component remains available at zero additional cost.</small>
      </div>
      <div className="st-block st-list">
        <div className="st-strip"><h3>{a.scopes.get(current.path)!.name}</h3><small>{current.path}</small></div>
        <div className="arch-branch">
          {[undefined,...current.options.map(id=>family.variants.find(v=>v.id===id)!)].map(v=>{
            const model=v?.model, active=a.scopes.get(current.path)!;
            const d=model?model.definitions.find(x=>x.id===model.root)!:active.definition;
            return <div key={v?.id??"/"}>
              <small>{v?v.cost+(v.cost===1?" cost unit":" cost units"):"Installed"}</small>
              <strong>{v?implementationName(v):d.name}</strong>
              {d.parts.filter(p=>p.kind==="system").slice(0,5).map(p=><span key={p.id}>{p.name}</span>)}
              {!d.parts.some(p=>p.kind==="system") && <span>{d.parts.length} local {d.parts.length===1?"part":"parts"}</span>}
              <small>{d.ports.map(p=>p.name).join(", ")||"Internal"}</small>
            </div>;
          })}
        </div>
      </div>
      <div className="st-block st-list">
        <h3>Requirements</h3>
        {a.goals.filter(g=>g.min!==undefined || g.max!==undefined).slice(0,12).map((g,i)=>
          <div key={i} className="st-result"><div>{g.name}<small>{g.variable}</small></div>
            <span>{g.min!==undefined && "≥ "+number(g.min)} {g.max!==undefined && "≤ "+number(g.max)}</span></div>)}
        {a.book.pools?.map(p=><div key={p.id} className="st-result"><div>{p.name}</div><span>≤ {p.limit} {p.unit}</span></div>)}
        {a.root.definition.faults && <div className="st-result"><div>Failure probability<small>{a.root.definition.faults.basis}</small></div>
          <span>{a.root.definition.faults.limit===undefined?"Unbounded":"≤ "+chance(a.root.definition.faults.limit)}</span></div>}
        <p>Requirements take precedence over cost and performance. Equal designs favor fewer changes. A partial search can miss a better solution.</p>
      </div>
    </div>
    <form id="architecture-query" className="st-block st-list" onSubmit={e=>{
      e.preventDefault();
      try {
        if(raw===undefined && failed) throw Error(failed);
        if(raw && raw.length>200000) throw Error("Choose a smaller study.");
        const spec=studySchema.parse(raw===undefined?request():JSON.parse(raw));
        if(!spec.synthesis) throw Error("Include a synthesis configuration.");
        void start(spec);
      } catch(err){notify(message(err),true);}
    }}>
      <div className="st-strip"><h3>Search settings</h3>
        <Action type="button" onClick={()=>{
          if(raw!==undefined){edit(undefined);return;}
          try{edit(JSON.stringify(request(),null,2));}catch(e){notify(message(e),true);}
        }}>{raw===undefined?"Edit JSON":"Discard JSON"}</Action>
      </div>
      {raw!==undefined?<InputGroup label="Study request"><Textarea density="compact" rows={23} aria-label="Search JSON" value={raw} onChange={e=>edit(e.target.value)}/></InputGroup>:<>
        <Menu label="Optimize for" value={priority} choose={v=>prefer(v as Synthesis["priority"])} options={[
          {value:"cost",label:"Lowest installation cost"},{value:"risk",label:"Lowest failure probability",disabled:!a.root.definition.faults},
          {value:"performance",label:"Best measured performance",disabled:!a.goals.length}]}/>
        <div className="arch-fields">
          <Field type="number" step={1} min={0} max={32e9} label="Cost ceiling" value={budget} placeholder="No limit" onChange={e=>cost(e.target.value)}/>
          {!group&&<Field type="number" step={1} min={2} max={60} required label="Trial limit" value={count} onChange={e=>limit(e.target.value)}/>}
        </div>
        {!group&&seed.synthesis?.ranks&&<small>This starts a new search. Paste the exact ranks in JSON to repeat a fixed shortlist.</small>}
        {failed?<p role="alert">{failed}</p>:group?<small>Return to the sweep to set the group size and budget.</small>:<small>{space.value && Number(count)>=Number(space.value.affordable)?"Full comparison":"Adaptive search"} · {trials} designs including baseline</small>}
        {!!a.goals.length && <>
          <Menu label={priority==="performance"?"Measurement":"Tie breaker"} options={[{value:"",label:"No additional reading"},
            ...a.goals.map((g,i)=>({value:String(i),label:g.name+" · "+g.variable}))]} value={reading} choose={metric}/>
          {reading && <Menu label="Direction" value={direction} choose={v=>choose(v==="min"?"min":"max")}
            options={[{value:"max",label:"Maximize"},{value:"min",label:"Minimize"}]}/>}
        </>}
        {!!a.book.scenarios?.length && <Menu label="Scenario" value={protocol} choose={activate} options={[
          {value:"",label:"No scenario"},...a.book.scenarios.map(s=>({value:s.id,label:s.name}))]}/>}
        <details><summary>Reproducibility</summary>
          <Field label="Search seed" type="number" step={1} min={0} max={4294967295} value={random} onChange={e=>rng(e.target.value)}/>
          <Field label="Maximum drift (%)" type="number" min={0} max={200} value={tolerance} onChange={e=>drift(e.target.value)}/>
        </details>
        <AxisEditor a={a} operating={[...training,...reserve]} tuning={tuning} set={tune}/>
        <Conditions kind="Design" cases={training} set={train} axes={axes}/>
        <Conditions kind="Reserved" cases={reserve} set={hold} axes={axes}/>
        {!reserve.length && <small>Add a reserved condition to test the selection after ranking.</small>}
      </>}
      <Action primary disabled={disabled} type="submit">{group?"Use these conditions":"Run comparison"}</Action>
    </form>
  </div>;
}
