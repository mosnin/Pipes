"use client";
import { Select } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import {Action} from "@/components/cloud/ui";
import {indices} from "@/domain/studio/diagnosis/choose";
import type {Study} from "@/domain/studio/diagnosis/model";
import {classify} from "@/domain/studio/diagnosis/evidence";
import {counted,when} from "./evidence";

type Props={
  r:Study;mode:number|null;setMode:(m:number|null)=>void;data:Record<string,string>;
  write:(data:Record<string,string>)=>void;back:()=>void;
};
const state={ambiguous:"Multiple groups fit",inconsistent:"No design fits",provisional:"One possible group",identified:"Group identified"};
const parse=(s:string)=>{
  if(!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s))return null;
  const n=Number(s);
  if(!n&&/[1-9]/.test(s.split(/[eE]/)[0]))return null;
  if(!Number.isFinite(n)||Math.abs(n)>1e80||n&&Math.abs(n)<1e-80)return null;
  return n;
};

export function Readings({r,mode,setMode,data,write,back}:Props){
  const {tests,designs,missing,faulty}=r.plan;
  const ordered=indices(r.study.choice.set);
  const input=(k:number)=>data[tests[k].id]??(mode===null?"":String(r.predictions[mode][k].estimate));
  const observations:Record<string,number>={};
  const invalid:string[]=[];
  for(const k of ordered){
    const value=input(k).trim();
    if(!value)continue;
    const n=parse(value);
    if(n===null)invalid.push(tests[k].id);
    else observations[tests[k].id]=n;
  }
  const result=invalid.length?undefined:classify(r,observations);
  const status=result?.status;
  return <>
    <div className="dx-mode">
      <label>Observation source
        <Select size="sm" aria-label="Observation source" value={String(mode??"")}
          onValueChange={choice=>setMode(choice===""?null:Number(choice))}
          options={[{value:"",label:"Manual entry"},...designs.map((d,i)=>({value:String(i),label:`Simulate ${d.id}`}))]} />
      </label>
      <Action onClick={()=>write({})}>{mode===null?"Clear":"Undo edits"}</Action>
      <Action onClick={back}>Back to plan</Action>
      <small>Readings stay here. Changing plans or sources clears them.</small>
    </div>
    <div className="dx-split">
      <section>
        <h3>{mode===null?"Recorded displacements":"Simulated displacements"}<small>{counted(ordered.length,"test")}</small></h3>
        {!ordered.length&&<p className="dx-note">Choose a budget that includes at least one test.</p>}
        {ordered.map(k=>{
          const t=tests[k];
          return <div className="dx-measure" key={t.id}>
            <label><span><strong>{t.id} · {t.station}</strong><small>{t.reading} · ±{t.tolerance} {r.units[t.reading]}</small></span>
              <Input density="compact" aria-label={t.id+" displacement"} value={input(k)} type="text" autoComplete="off"
                onChange={e=>write({...data,[t.id]:e.target.value})}
                placeholder="Missing" spellCheck={false} aria-invalid={invalid.includes(t.id)} maxLength={96}/>
            </label>
            <small>Pulse {t.input} {t.pulse>0?"+":""}{t.pulse} {r.units[t.input]} · {when(t,r.time)}</small>
          </div>;
        })}
        <p className="dx-note">Use the final change against the undisturbed baseline. Leave unavailable tests blank.
          One missing reading discards every reading from its station. {mode!==null&&"Simulated numbers are rounded. Edit them to rehearse a bad or missing report."}</p>
      </section>
      <aside>
        <h3>Compatible designs<small>Up to {missing} missing · {faulty} faulty</small></h3>
        {!result||!status?<p className="dx-alert" role="alert">Enter a finite value or leave the test blank for {invalid.join(", ")}.</p>:<>
          <div className="dx-result" role="status" data-result={status}>
            <small>{mode===null?"Manual observations":"Simulation"+(Object.keys(data).length?" with edits":"")}</small>
            <strong>{state[status]}</strong>
            {result.groups.length>0&&<span>{result.groups.join(" · ")}</span>}
            <small>{result.read} of {counted(result.selected,"reading")} used{result.lost.length?" · Missing "+result.lost.join(", "):""}</small>
          </div>
          {!result.withinLossLimit&&<p className="dx-alert">Missing stations exceed the limit. Check the reports before relying on this finding.</p>}
          {r.study.status!=="ready"&&<p className="dx-alert">This budget leaves some pairs unresolved. The plan has no complete guarantee.</p>}
          {result.candidates.map(q=><div className="dx-verdict" key={q.id} data-possible={q.possible}>
            <span><strong>{q.id}</strong><small>Group · {q.group}</small></span>
            <span>{q.possible?"Possible":"Outside limit"}<small>{q.out.length?"Conflicts at "+q.out.join(", "):"No station conflict"}</small></span>
          </div>)}
          <p className="dx-note">Identification is conditional on the designs, error limits and resets in the plan.
            A contradiction may point to another design or a problem with those assumptions. This view cannot approve a change.</p>
        </>}
      </aside>
    </div>
  </>;
}
