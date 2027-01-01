"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useCloud } from "@/components/cloud/data";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { ArrowLeft, ArrowRight, Download } from "@/components/ui/icon";
import { prettyUnit } from "@/domain/studio/evaluate";
import { addedCounters } from "@/domain/studio/counter";
import { eventCounter, type EventCounter } from "@/domain/studio/format";
import { startingOrders, timedStreams } from "@/domain/studio/schedules/seed";
import { memoryPlan } from "@/domain/studio/memory-plan";
import { CounterPanel } from "./counter-panel";
import { ScheduleConflict } from "@/domain/studio/requirements";
import { ChooseScenarios, RequirementComparison, type ReviewRequests } from "./required-scenarios";
import { eligible, serviceTrace, trackCycle, trackEvent, tracker } from "@/domain/studio/service-cycle";
import { explore } from "@/domain/studio/states";
import { CycleEditor, interleave, ServiceTimeline } from "./service-order";
import { progressTrace, targets, type Progress, type ProgressPath, type Preference } from "@/domain/studio/progress";
import { certificate, decision, progressBounds, progressTrial, proposeProgress, type Proposal as PolicyProposal, type SolvedProgress } from "@/domain/studio/progress-review";
import type { Exploration, Finding } from "@/domain/studio/states";
import type { Rule } from "@/domain/studio/protocol";
import { useStudio, message } from "./context";
import { Field, Head, Menu, saveFile } from "./controls";
import { ProgressMap } from "./progress-map";
import "./progress.css";

type Panel={graph:Exploration;go:(tab:"Machines"|"Scenarios"|"Reachability")=>void};
type Props={g:Exploration;p:SolvedProgress};
type Trial={result?:ReturnType<typeof progressTrial>;error?:string};
type Reviewed=Extract<Progress,{projection:unknown}>;
const status={
  ready:"Ready for review",satisfied:"Already guaranteed",conflict:"Rule conflict",
  impossible:"No guarantee",limited:"Recheck incomplete",unknown:"Search incomplete"
};
const labels={
  allow:"Allowed",required:"Required by scenario",blocked:"Blocked by scenario",external:"External",exclude:"Leaves safe return",nondecreasing:"Delays return",
  violation:"Unsafe state",obstruction:"Can force failure",other:"Other choice"
};
function condition(g:Exploration,r:Rule) {
  return r.when.map(t=>{
    const region=g.network.regions[t.region];
    return (region.path||"root")+(t.not ? " ≠ " : " = ")+region.states[t.state].id;
  }).join(" and ");
}

export function ProgressPanel({graph,go}:Panel) {
  const {a:base,exercise,planSchedules,change:open,remember}=useStudio();
  const {params}=useCloud();
  const choices=useMemo(()=>targets(graph),[graph]);
  const goals=useMemo(()=>eligible(graph),[graph]);
  const tracked=base.root.definition.protocol?.rotation?.id;
  const canStage=!tracked && goals.length>=2;
  const [target,changeTarget]=useState(params.get("rule"));
  const [stage,enable]=useState(()=>canStage && !target && (params.has("cycle") || ["lab","fleet"].includes(base.book.root)));
  const [editing,edit]=useState(false);
  const [order,change]=useState(()=>{
    const wanted=params.get("cycle");
    const first=goals.slice(0,16).map(r=>r.id);
    if(wanted && wanted!=="all" && wanted!=="alternate") {
      const list=wanted.split(",",17);
      if(list.length>=2 && list.length<=16 && new Set(list).size===list.length && list.every(id=>goals.some(r=>r.id===id))) return list;
    }
    return wanted==="alternate" || (!wanted && base.book.root==="fleet") ? interleave(first) : first;
  });
  const staging=stage && canStage;
  const [preference,prefer]=useState<Preference>(()=>params.get("preference")==="direct" ? "direct" : "preserve");
  const [required,setRequired]=useState<string[]>(()=>{
    const ids=params.get("required");
    return ids ? ids.split(",",9) : [];
  });
  const [chosen,setCounter]=useState<EventCounter|"invalid"|undefined>(()=>{
    const spec=params.get("counter");
    if(spec===null) return;
    const [list,mode,count,definition,...rest]=spec.split(",",5);
    const [event,...also]=list.split("~",9);
    const parsed=eventCounter.safeParse({event,mode,values:Number(count),...(also.length ? {also} : {}),
      ...(definition!==undefined ? {definition} : {})});
    return !rest.length && parsed.success ? parsed.data : "invalid";
  });
  const [custom,showCounter]=useState(false);
  const installed=chosen && chosen!=="invalid" && chosen.definition ?
    base.book.definitions.find(d=>d.id===chosen.definition)?.protocol?.counter : base.root.definition.protocol?.counter;
  const canCount=!installed;
  const counter=canCount && chosen!=="invalid" ? chosen : undefined;
  const invalid=canCount && chosen==="invalid";
  const staged=!!counter || staging;
  const [test,pick]=useState(exercise || required[0] || base.book.scenarios?.[0]?.id || "");
  const scenarios=base.book.scenarios ?? [];
  const selected=scenarios.find(s=>s.id===test);
  const modeRule=choices.find(r=>r.id===target) ?? choices.find(r=>r.id===tracked) ?? choices.find(r=>r.kind==="recur") ?? choices[0];
  const {a,g,id,error:setup}=useMemo(()=>{
    if(invalid) return {error:"Choose an event, counter mode and 2–32 values.",a:base,g:graph,id:undefined};
    if(staged) {
      try {
        const c=staging ? trackCycle(base,order) : {a:base,id:modeRule?.id};
        const a=counter ? trackEvent(c.a,counter) : c.a;
        return {a,id:c.id,g:explore(a)};
      } catch(e) { return {error:message(e),a:base,g:graph,id:undefined}; }
    }
    return {a:base,g:graph,id:modeRule?.id};
  },[base,graph,order,staging,modeRule,staged,counter,invalid]);
  const {review,error,requests,contract}=useMemo<Partial<PolicyProposal> & {error?:string}>(()=>{
    if(!id) return {};
    try {
      if(required.length>8 || new Set(required).size!==required.length ||
        required.some(key=>!a.book.scenarios?.some(s=>s.id===key)))
        return {error:"Choose up to eight different scenarios from this model."};
      return proposeProgress(a,g,id,preference,staged ? base : undefined,required.length ? required : undefined);
    }
    catch(e) {
      if(e instanceof ScheduleConflict && e.prior) {
        const {current,prior}=e;
        const name=(id:string)=>a.book.scenarios?.find(s=>s.id===id)?.name ?? id;
        const keep=prior.decision==="keep" ? prior : current;
        const cut=prior.decision==="keep" ? current : prior;
        return {error:name(keep.scenario)+" (#"+(keep.command+1)+") must allow "+current.event+
          " at S"+current.state+". "+name(cut.scenario)+" (#"+(cut.command+1)+") must block it in the same state. "+
          "Remove a requirement or model what distinguishes the two requests."};
      }
      return {error:message(e)};
    }
  },[a,g,id,preference,staged,base,required]);
  const exerciseId=selected?.id;
  const plan=useMemo(()=>canCount && requests && id ?
    memoryPlan(g,id,requests,addedCounters(base,g.network).map(c=>c.index)) :
    undefined,[canCount,g,id,requests,base]);
  const search=useMemo(()=>id && required.length ?
    {rule:id,cycle:staging ? order : undefined,preference,required,exercise:exerciseId} :
    undefined,[id,required,staging,order,preference,exerciseId]);
  const trial=useMemo<Trial>(()=>{
    if(!exerciseId || !review || !("next" in review)) return {};
    try { return {result:progressTrial(base,review,exerciseId)}; }
    catch(e) { return {error:message(e)}; }
  },[base,review,exerciseId]);
  const held=!!trial.error || trial.result?.after?.ok===false;
  if(!modeRule) return <div className="st-block st-list">
    <h3>Choose a recurring checkpoint</h3>
    <p>Add a rule for a state the system should reach, then check whether every path keeps returning to it.</p>
    <div><Action onClick={()=>go("Machines")}>Edit machines</Action></div>
  </div>;
  const cycle=id ? tracker(g,id) : undefined;
  const option="cycle:";
  function select(value:string) {
    enable(value===option);
    edit(false);
    if(value!==option) changeTarget(value);
  }
  return <div className="pr">
    <Head title={cycle || staging ? "Service cycle" : "Recurring checkpoint"}
      detail={cycle ? cycle.goals.length+" goals · "+(staging ? graph.nodes.length+" source states · "+g.nodes.length+" with memory" : "Tracking "+cycle.id) :
        staging ? "Choose the conditions for each round." : condition(graph,modeRule)}>
      {review && <span role="status" className="pr-status" data-kind={held?"hold":review.status}>{held?"Scenario on hold":status[review.status]}</span>}
      {canStage && (staging ? <Action aria-expanded={editing} onClick={()=>edit(!editing)}>{editing?"Done":"Edit order"}</Action> :
        <Action onClick={()=>select(option)}>Service cycle</Action>)}
      {id && review && (review.status==="ready" || review.status==="satisfied") && timedStreams(base).length>=2 &&
        <Action onClick={()=>{
          const policy={...(staging ? {cycle:order} : {rule:id}),preference,...(counter ? {counter} : {})};
          planSchedules({book:base.book,input:startingOrders(base,policy,required)});
          remember(undefined);
          open("Schedules");
        }}>Test schedules</Action>}
      {invalid && <Action onClick={()=>setCounter(undefined)}>Remove counter</Action>}
      {canCount && !plan && !counter && !invalid && !custom && !!graph.network.actions.length &&
        <Action onClick={()=>showCounter(true)}>Add counter</Action>}
      {review && review.status!=="unknown" && <Action disabled={!!trial.error} onClick={()=>saveFile(a.book.root+"-progress.json",
        JSON.stringify(certificate(a,g,review,trial.result?.before.id,staged ? base : undefined,contract)))}><Download/>Proof JSON</Action>}
    </Head>
    <div className="st-block pr-controls">
      <Menu label="Checkpoint" value={staging ? option : modeRule.id} choose={select} options={[
        ...(canStage ? [{value:option,label:"Service cycle · "+order.length+" goals"}] : []),
        ...choices.map(r=>({value:r.id,label:r.name+" · "+r.id}))
      ]}/>
      <Menu label="Control policy" value={preference} choose={s=>prefer(s as Preference)}
        options={[{value:"preserve",label:"Keep optional steps"},{value:"direct",label:"Prioritize short returns"}]}/>
      {scenarios.length>0 && <Menu label="Scenario check" value={selected?.id ?? "off:"}
        options={[...scenarios.map(s=>({value:s.id,label:s.name})),{value:"off:",label:required.length?"Required scenarios only":"State rules only"}]} choose={pick}/>}
      {!!scenarios.length && !required.length && <Action className="pr-start"
        onClick={()=>setRequired([exerciseId || scenarios[0].id])}>Require commands</Action>}
    </div>
    {!!required.length && <ChooseScenarios options={scenarios} required={required} set={setRequired}/>}
    {staging && (editing || setup) && <CycleEditor order={order} change={change} choices={goals}/>}
    {canCount && (plan || counter || custom) &&
      <CounterPanel source={base} g={g} plan={plan} search={search} counter={counter}
        choose={c=>{setCounter(c);showCounter(false);}} close={()=>showCounter(false)}/>}
    {(!review || review.status==="unknown") ?
      <div className="st-block"><p role="alert">{setup ?? error ?? review?.reason}</p></div> :
      <Review key={id+":"+preference+":"+(staging ? order.join(",") : "")+":"+required.join(",")+":"+JSON.stringify(counter)}
        g={g} p={review} go={go} trial={trial}
        evidence={contract && requests ? {a,source:staged ? base : undefined,requests,contract} : undefined}/>}
  </div>;
}

function Metrics({p,g}:Props) {
  const bounds=progressBounds(p);
  const {game}=p;
  const facts:[string,ReactNode][]=[
    ["Can force return",game.winning+" / "+g.nodes.length],
    ...(bounds ? [
      ["States retained",bounds.reachable],[tracker(g,p.game.rule.id)?"First round":"First visit",bounds.first+" events"],
      [tracker(g,p.game.rule.id)?"Next round":"Next visit",bounds.returnWithin ? bounds.returnWithin+" events" : "Terminal"],
      ["New controls",bounds.guards]
    ] as [string,ReactNode][] : [
      ["Safe return from S0",game.rank[0]>=0 ? "Yes" : "No"],["Search passes",game.passes],
      ["Unsafe states",game.hazard.reduce((n,v)=>n+v,0)]
    ] as [string,ReactNode][])
  ];
  return <dl className="pr-facts">
    {facts.map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
  </dl>;
}

function Review({p,g,go,trial,evidence}:Props & {go:Panel["go"];trial:Trial;evidence?:ReviewRequests}) {
  const [point,setPoint]=useState(0);
  const [cursor,seek]=useState(0);
  const [recipient,choose]=useState<string>();
  const cycle=tracker(g,p.game.rule.id);
  const checked="next" in p ? p : undefined;
  const path=useMemo(()=>recipient && cycle && checked ? serviceTrace(g,checked,cycle,recipient) :
    progressTrace(g,p.game,point),[g,p,point,recipient,cycle,checked]);
  const focus=path.moves[cursor-1]?.to ?? path.start;
  function select(key?:string) { choose(key); setPoint(0); seek(0); }
  function visit(i:number) { choose(undefined); setPoint(i); seek(0); }
  const result=checked?.projection;
  const tests=evidence?.contract.checks;
  const selected=trial.result?.before.id;
  const summary=evidence?.contract.ok && tests && (!selected || evidence.contract.ids.includes(selected))
    ? tests.length+" required scenario"+(tests.length===1?"":"s")+" passed · "+
      tests.reduce((sum,row)=>sum+row.fired,0)+" fired, "+tests.reduce((sum,row)=>sum+row.blocked,0)+" blocked" : undefined;
  const won=p.game.rank[point]>=0;
  return <>
    <Metrics p={p} g={g}/>
    {checked && <div className="st-block pr-gate">
      <span>{trial.error ?? summary ?? (trial.result?.after ? trial.result.after.ok ?
        "Scenario passed · "+trial.result.after.fired+" fired, "+trial.result.after.blocked+" blocked" :
        "Scenario on hold · "+(trial.result.after.firstMiss ? "Missed "+trial.result.after.firstMiss : trial.result.after.issue ?? "Violated "+trial.result.after.firstViolation) :
        "Any enabled event may be chosen. Bounds are measured in events.")}</span>
      <Action onClick={()=>document.querySelector<HTMLElement>(".pr-check")?.focus()}>Review checks</Action>
    </div>}
    {p.reason && <div className="st-block pr-warning" role="status">{p.reason}</div>}
    {evidence && <RequirementComparison {...evidence} p={p} g={g} visit={i=>{
      visit(i);
      requestAnimationFrame(()=>document.querySelector<HTMLElement>(".pr-inspect")?.focus());
    }}/>}
    {cycle && <ServiceTimeline g={g} cycle={cycle} p={checked} path={path} cursor={cursor} seek={seek}
      recipient={recipient} select={select}/>}
    <div className="pr-body">
      <div>
        <div className="st-block">
          <div className="st-strip">
            <h3>{won ? "Return paths" : "How progress can fail"}</h3>
            <div className="st-actions">
              <Action disabled={!recipient && point===0 && cursor===0} onClick={()=>visit(0)}>From S0</Action>
              {result && result.returns>0 && <Action onClick={()=>visit(result.returnStart)}>Longest return</Action>}
            </div>
          </div>
          {checked && result?.reachable.has(point) && <ProgressMap p={checked} g={g} path={path} focus={focus} visit={visit}/>}
          {result && !result.reachable.has(point) && <p>This state is outside the proposed system. Showing the original search.</p>}
          {!won && <p>The scheduler can choose any external event or required action. This trace shows one path. The proof covers every choice.</p>}
          <Route key={recipient ?? point} g={g} path={path} cursor={cursor} seek={seek}/>
        </div>
        <State key={focus} p={p} g={g} focus={focus} visit={visit}/>
      </div>
      <aside>
        {checked && <Proposal g={g} p={checked} trial={trial} go={go}/>}
        <div className="st-block st-list">
          <h3>What the guarantee covers</h3>
          <p>Every permitted path must respect safety rules and keep reaching this condition, or finish there. A checkpoint can stay true across steps.</p>
          {cycle && <p>Each local event updates the remembered turn. The cycle can include extra visits. Every selected condition must hold at a terminal. Recheck the parent after combining systems.</p>}
          {p.game.rule.after && <p>The checkpoint applies from every state, even before the original trigger.</p>}
          <p>Only controlled decisions can be blocked. The bounds count events and assume the next event happens. A clock deadline needs a separate timing check.</p>
          <p>{p.game.preference==="direct" ? "Keep only rank-decreasing choices between visits. This may skip optional work." :
            p.game.detours?.complete ? "Optional detours are kept when they cannot introduce an endless wait." :
            "The optional detour scan reached its limit. Remaining shortcuts are restricted. The return proof is complete."}</p>
          <div className="st-actions">
            <Action onClick={()=>go("Machines")}>Edit rules</Action>
            <Action onClick={()=>go("Reachability")}>Original search</Action>
          </div>
        </div>
      </aside>
    </div>
  </>;
}
function Route({g,path,cursor,seek}:{g:Exploration;path:ProgressPath;cursor:number;seek:(i:number)=>void}) {
  const n=path.moves.length, first=pageOf(cursor,9);
  const ends={
    checkpoint:"Checkpoint",cycle:"Loop to step "+path.repeats,terminal:"Terminal",deadlock:"Deadlock",violation:"Safety violation"
  };
  const e=path.moves[cursor-1];
  const action=e && g.network.actions[e.action];
  return <div className="pr-route">
    <div className="st-strip">
      <strong>{n} events · {ends[path.stop]} at S{path.end}</strong>
      <div className="st-actions">
        <Action aria-label="Previous step" disabled={!cursor} onClick={()=>seek(cursor-1)}><ArrowLeft/></Action>
        <span>{cursor} / {n}</span>
        <Action aria-label="Next step" disabled={cursor>=n} onClick={()=>seek(cursor+1)}><ArrowRight/></Action>
      </div>
    </div>
    <div className="pr-run" role="group" aria-label="Path steps">
      {Array.from({length:Math.min(n+1-first,9)},(_,i)=>i+first).map(i=>{
        const event=path.moves[i-1];
        const act=event && g.network.actions[event.action];
        return <SurfaceButton key={i} surface="studioTransition" onClick={()=>seek(i)}
          aria-label={"Step "+i+(act ? " · "+act.id : " · Start")} aria-pressed={cursor===i}
          data-loop={path.repeats===i} title={act?.id ?? "Start"}>
          <span>{i}</span>S{event?.to ?? path.start}
        </SurfaceButton>;
      })}
    </div>
    {path.stop!=="checkpoint" && n>0 && <div className="pr-steps">
      <Paged items={path.moves} label="path events" row={(s,i)=>{
        const a=g.network.actions[s.action];
        return <SurfaceButton surface="studioTransition" key={i} aria-pressed={cursor===i+1} onClick={()=>seek(i+1)}
          data-cycle={path.repeats!==undefined && i>=path.repeats}>
          <small>{i+1}</small><span>{a.id}<small>{a.external ? "External" : "Controlled"}</small></span>
          <span>S{s.from} → S{s.to}</span>
        </SurfaceButton>;
      }}/>
    </div>}
    <div className="pr-caption">{action ? <><strong>{action.id}</strong> · {action.external ? "External" : "Controlled"} · S{e.from} → S{e.to}</> :
      "Start at S"+path.start}{path.repeats===cursor && " · Loop begins"}</div>
  </div>;
}
function pageOf(n:number,size:number) {return Math.floor(n/size)*size;}
function Paged<T>({items,row,size=8,label}:{items:T[];row:(x:T,i:number)=>ReactNode;size?:number;label:string}) {
  const [index,change]=useState(0);
  const at=Math.min(index,pageOf(Math.max(0,items.length-1),size));
  return <>
    {items.slice(at,at+size).map((v,i)=>row(v,at+i))}
    {items.length>size && <div className="st-strip pr-pager">
      <Action disabled={!at} aria-label={"Previous "+label} onClick={()=>change(at-size)}><ArrowLeft/></Action>
      {at+1}–{Math.min(at+size,items.length)} of {items.length}
      <Action disabled={at+size>=items.length} aria-label={"Next "+label} onClick={()=>change(at+size)}><ArrowRight/></Action>
    </div>}
  </>;
}

function State({g,p,focus,visit}:Props & {focus:number;visit:(id:number)=>void}) {
  const node=g.nodes[focus];
  const [wanted,enter]=useState(String(focus));
  const rank=p.game.rank[focus], hazard=p.game.hazard[focus];
  const info=hazard ? "Safety violation" : rank<0 ? "Losing layer "+p.game.removed[focus] : !rank ? "Checkpoint" : rank+" events remaining";
  return <div className="st-block pr-inspect" tabIndex={-1}>
    <div className="st-strip">
      <h3>S{focus} · {info}</h3>
      <form onSubmit={e=>{e.preventDefault(); if(g.nodes[Number(wanted)]) visit(Number(wanted));}}>
        <Field label="Source state" required type="number" value={wanted} min={0} max={g.nodes.length-1} step={1} onChange={e=>enter(e.target.value)}/>
        <Action type="submit">Start here</Action>
      </form>
    </div>
    <div className="pr-values">
      <Paged items={g.network.regions} label="machines" row={r=><div key={r.path}>
        <small>{r.path || "root"}</small><strong>{r.states[node.state[r.index]].name}</strong>
      </div>}/>
    </div>
    {node.out.length ? <div className="pr-options">
      <Paged items={node.out} label="events" row={e=>{
        const a=g.network.actions[e.action],kind=decision(g,p.game,e);
        return <SurfaceButton surface="studioTransition" key={a.id} data-kind={kind} onClick={()=>visit(e.to)}>
          <span>{a.id}</span><small>{a.external && kind!=="external" ? "External · " : ""}{labels[kind]}</small>
          <span>→ S{e.to}</span>
        </SurfaceButton>;
      }}/>
    </div> : <p>{node.terminal ? "Marked terminal." : "Unexpected stop. No events are enabled."}</p>}
  </div>;
}

function RuleRow({before,after}:{before?:Finding;after:Finding}) {
  return <div className="st-result"><div>{after.rule.name}<small>{after.rule.id}</small></div>
    <span className="st-verdict" data-verdict={before?.verdict}>{before?.verdict ?? "new"}</span><span>→</span>
    <span className="st-verdict" data-verdict={after.verdict}>{after.verdict}</span>
  </div>;
}
function Proposal({g,p,go,trial}:{g:Exploration;p:Reviewed;go:Panel["go"];trial:Trial}) {
  const {update,rehearse}=useStudio();
  const {next,book,blocks,projection}=p;
  const test=trial.result;
  const exercise=test?.before.id;
  const OK=!trial.error && (!test || !!test.after?.ok);
  const apply=()=>{
    if(!OK || !book || p.status!=="ready") return;
    if(update(()=>book,"Applied return policy to the draft")) {
      if(exercise) rehearse(exercise);
      go("Reachability");
    }
  };
  return <>
    <div className="st-block st-list pr-check" role="region" aria-label="Proposal checks" tabIndex={-1}>
      <div className="st-strip"><h3>Recheck</h3><span>{next.findings.filter(f=>f.verdict==="pass").length}/{next.findings.length} rules pass</span></div>
      {!!test && <div className="pr-test">
        <strong>Scenario · {exercise}</strong>
        {test.before && <p>Original · {test.before.missed} missed, {test.before.violations} {test.before.violations===1 ? 'violation' : 'violations'}</p>}
        {test.after && <p data-pass={test.after.ok}>{test.after.ok ? "Pass" : "Hold"} · {test.after.fired} fired, {test.after.blocked} blocked, {test.after.missed} missed</p>}
        {test.after?.firstMiss && <p>Missed {test.after.firstMiss}</p>}
        {test.after?.pool && <p>Reserved · {test.after.pool.peak.toLocaleString("en-US")} / {test.after.pool.limit.toLocaleString("en-US")} {prettyUnit(test.after.pool.unit)} in {test.after.pool.id}</p>}
        {test.after?.issue && <p data-pass={false}>{test.after.issue}</p>}
        {test.after?.firstViolation && <p>Violated {test.after.firstViolation}</p>}

        {p.status==="satisfied" && <Action onClick={()=>{rehearse(exercise!);go("Scenarios");}}>Replay scenario</Action>}
      </div>}
      {p.status==="ready" && <div>
        <Action primary disabled={!OK} onClick={apply}>Apply to draft</Action>
        {!OK && <p>The scenario must pass while selected.</p>}
      </div>}
      <div>
        <Paged label="rules" items={next.findings} row={f=><RuleRow key={f.rule.id} after={f}
          before={g.findings.find(item=>item.rule.id===f.rule.id)}/>}/>
      </div>
    </div>
    <div className="st-block st-list">
      <h3>Proposed controls · {blocks.length}</h3>
      <p>{projection.cuts} decisions blocked. All {projection.external} external transitions in the retained states stay available.</p>
      {!!blocks.length && <div>
        <Paged label="controls" items={blocks} size={6} row={(b,i)=><div className="st-result" key={i}>
          <div>{b.event}<small>Block when {b.when.map(t=>(t.path || "root")+" = "+t.state).join(" and ")}</small></div>
        </div>}/>
      </div>}
      {p.status==="ready" && p.game.rule.kind!=="recur" && <p>Add recurrence rule <strong>{p.checkpoint}</strong> at the root.</p>}
    </div>
  </>;
}
