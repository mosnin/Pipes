"use client";
import {useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {type Results,Matrix,Pages} from "./shared";

const checks={admission:"Can run",completion:"Can finish",external:"External event"};
export function Events({result}:{result:Results}){
  const [selection,pick]=useState(0);
  const lang=result.language;
  if(!lang)return <p className="st-block">No state machines are installed in these versions.</p>;
  const active=lang.witnesses[selection]??lang.witnesses[0];
  return <>
    <div className="rv-row rv-wrap"><strong>{lang.closed?"All reachable combinations checked":"Incomplete exploration"}</strong>
      <span>{lang.states} states · {lang.alphabet} events · {lang.transitions} steps checked</span></div>
    {!lang.closed&&<p role="alert" className="st-block">Stopped at the {lang.limit} limit. A witness still shows a difference. Other sequences may remain unchecked.</p>}
    {!active?<p className="st-block">{lang.closed?"All event sequences preserve the observed changes in admission, completion and external control.":"No difference found within this bound."}</p>:
      <div className="rv-dual">
        <section>
          <div className="rv-row"><h3>Shortest examples</h3><span>One per difference</span></div>
          {lang.witnesses.map((item,i)=><SurfaceButton surface="revisionLine" key={i}
            aria-pressed={item===active} onClick={()=>pick(i)}>
            <span className="rv-code">{String(i+1).padStart(2,"0")}</span>
            <span className="rv-item"><strong>{checks[item.check]}</strong>
              <small>{item.events.at(-1)??"Initial state"} · {item.events.length} steps</small></span>
            <span data-flag="true">{item.actual[3]?"Newly allowed":"Lost"}</span>
          </SurfaceButton>)}
        </section>
        <section className="rv-side">
          <div className="rv-row"><h3>Sequence {lang.witnesses.indexOf(active)+1}</h3><span>{checks[active.check]}</span></div>
          <Matrix title="Outcome" rows={[{key:"answer",label:"Answer",cells:active.actual.map(v=>v?"Yes":"No"),flag:true}]}/>
          <p className="st-block">The drafts require <strong>{active.expected?"yes":"no"}</strong>. The combined model answers <strong>{active.actual[3]?"yes":"no"}</strong>.</p>
          <Pages key={selection} unit="steps" rows={active.events} show={(events,first)=>
            <ol className="rv-steps" aria-label="Event sequence" start={first+1}>
              {events.map((name,i)=><li key={first+i}><code>{name}</code></li>)}
            </ol>}/>
          {!active.events.length&&<p className="st-block">The versions differ before the first event.</p>}
        </section>
      </div>}
    <p className="st-block">Each named event advances every version that can accept it. Once a sequence is blocked it stays blocked. Completion requires all physical regions to be terminal. This check covers discrete events, excluding continuous timing and progress guarantees.</p>
  </>;
}
