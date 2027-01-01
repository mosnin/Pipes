"use client";

import {useState} from "react";
import {exercise,original,rehearsal,threshold,count,type Exercise} from "@/domain/cloud/providers/rehearsal";
import {activeHolds,signal,MIN_CALLS,WIDTH} from "@/domain/cloud/metrics";
import {labels,stages} from "@/domain/cloud/providers/guard-metrics";
import {Select} from "@/components/ui/select";
import {Switch} from "@/components/motion/switch";
import {Action,InputGroup,Quiet,Section,State} from "./ui";
import {GuardReview} from "./guard-review";
import "./guard-monitor.css";

export function DispatchDrill(){
  const [session,update]=useState(rehearsal);
  const [draft,change]=useState<Exercise>(original);
  const [selected,view]=useState(0);
  const {state,history}=session;
  const current=history[selected];
  const row=state.closed[selected];
  const focus=current.spec;
  const alert=signal(state);
  const active=activeHolds(state.closed,threshold);
  const latest=state.closed[0];
  const warning=active.map(k=>labels[k]+((latest.guards?.[k]?.commands??0)<MIN_CALLS?" recovery unverified":" threshold reached")).join(" · ");
  const recovered=alert?.topic==="completed"&&alert.at===latest.start+WIDTH;
  const run=(spec:Exercise)=>{
    update(exercise(session,spec));
    view(0);
  };
  return <div className="gd-bench">
    <Section title="Dispatch rehearsal" actions={<Action onClick={()=>{change(original);update(rehearsal());view(0);}}>Reset example</Action>}>
      <p className="gd-intro">Run {count} independent projects through approval, claim, begin and renewal. Change access at one stage. No provider runs and no telemetry leaves this tab.</p>
      <div className="gd-controls">
        <InputGroup label="Interrupt at">
          <Select size="sm" aria-label="Interrupt at" value={draft.stage} options={stages.map(k=>({value:k,label:labels[k]}))}
            onValueChange={value=>change({...draft,stage:value as Exercise["stage"]})}/>
        </InputGroup>
        <InputGroup label="Access change">
          <Select size="sm" aria-label="Access change" value={draft.reason} options={[{value:"missing",label:"Tool unavailable"},{value:"unverified",label:"Check failed"}]}
            onValueChange={value=>change({...draft,reason:value as Exercise["reason"]})}/>
        </InputGroup>
        <InputGroup label="Projects affected">
          <Select size="sm" aria-label="Projects affected" value={String(draft.blocked)} options={[0,1,3,4,8,12,20,24,32,40].map(n=>({value:String(n),label:n+" of "+count}))}
            onValueChange={value=>change({...draft,blocked:Number(value)})}/>
        </InputGroup>
        <div className="cloud-actions">
          <Action primary onClick={()=>run(draft)}>Run interval</Action>
          <Action onClick={()=>run({...draft,blocked:0})}>Restore access</Action>
        </div>
      </div>
      {draft.stage==="claim"&&<div className="gd-fallback">
        <Switch ariaLabel="Offer an independent archive task" checked={draft.fallback} onCheckedChange={fallback=>change({...draft,fallback})}/>
        <span>Offer an independent archive task</span>
      </div>}
      <div className="gd-status" role="status">
        <State value={active.length?"hold":"passed"} label={warning||(recovered?"Recovered":"Within limits")}/>
        <span>Latest interval · {latest.errors} service errors · {latest.calls} commands</span>
      </div>
    </Section>
    {active.some(k=>(latest.guards?.[k]?.commands??0)<MIN_CALLS)&&<p className="gd-recovery">The last alert stays open until at least {MIN_CALLS} commands reach that stage in one interval.</p>}
    <div className="gd-history" role="group" aria-label="Five-minute intervals">
      {history.map((item,i)=><Action key={item.number} aria-pressed={i===selected} onClick={()=>view(i)}>
        <span>Interval {item.number}</span>
        <span>{item.spec.blocked?labels[item.spec.stage]+" · "+item.spec.blocked:"Access intact"}</span>
      </Action>)}
    </div>
    <div className="gd-caption">
      Interval {current.number} · {focus.blocked?labels[focus.stage]+" · "+(focus.reason==="missing"?"Tool unavailable":"Check failed")+" for "+focus.blocked+" projects":"Access intact"}
      {focus.stage==="claim"&&focus.fallback?" · Archive offered":""}
    </div>
    <GuardReview key={row.start} row={row} limit={threshold} sample/>
    <Quiet>Each interval covers five simulated minutes. A stage needs {MIN_CALLS} commands for a threshold decision. A quiet stage cannot clear an earlier alert. Restoring access tests the next group of projects.</Quiet>
  </div>;
}
