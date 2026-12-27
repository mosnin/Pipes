"use client";

import { useState } from "react";
import { Action } from "@/components/cloud/ui";
import { Textarea } from "@/components/ui/input";
import { Add, Dismiss } from "@/components/ui/icon";
import { chooseChannel } from "@/domain/studio/response/spec";
import { resiliencePlan } from "@/domain/studio/study";
import { parseSearch, type SearchInput } from "@/domain/studio/resilience/seed";
import { message, number, reading, Tool, useStudio } from "./context";
import { Field, Head, Menu, saveFile, toggleList, useChoices } from "./controls";
import { Numeric } from "./response-setup";

const tabs=["Criteria","Designs","Shocks","JSON"] as const;
type Form=SearchInput & {inputs:string[]};
type Editor={draft:Form;modify:(action:(d:Form)=>void)=>void};
const init=(s:SearchInput):Form=>({...s,inputs:s.axes.map(x=>x.values.join(", "))});
const sections=(d:Form)=>[...d.design,...d.validation];
const priorities=[
  {value:"change",label:"Smallest change"},
  {value:"peak",label:"Lowest peak"},
  {value:"tail",label:"Lowest deviation after deadline"}
];

function Criteria({draft,modify}:Editor) {
  const {a,report}=useStudio();
  const s=draft.resilience, c=s.challenge;
  const {unit,dt,start,stop}=a.book.time;
  const tick=Math.round((s.at-start)/dt);
  const signals=useChoices().vars.filter(v=>a.variables.get(v.value)!.part.kind!=="constant");
  const free=signals.find(v=>!s.outputs.some(o=>o.path===v.value));
  const output=(path:string)=>({...chooseChannel(a,path),target:report?.run.series[path]?.[tick]??0});
  return <>
    <div className="st-block st-list">
      <div className="st-strip"><h3>Acceptance criteria</h3><small>{reading(start,unit)} to {reading(stop,unit)} · Step {number(dt)}</small></div>
      <div className="rr-fields">
        <Numeric label="Shock time" value={s.at} change={v=>modify(d=>d.resilience.at=v)} />
        <Numeric label="Recover by" value={s.recoverBy} change={v=>modify(d=>d.resilience.recoverBy=v)} />
        <Numeric label="Minimum dwell" value={s.dwell} change={v=>modify(d=>d.resilience.dwell=v)} />
        <Numeric label="Peak limit" value={s.limit} change={v=>modify(d=>d.resilience.limit=v)} />
        <Numeric label="Recovery band" value={s.band} change={v=>modify(d=>d.resilience.band=v)} />
        <Numeric label="Drift limit (%)" value={100*draft.maxDrift} change={v=>modify(d=>d.maxDrift=v/100)} />
      </div>
      <p>Meet the peak limit from the shock onward. Stay inside the tighter band from the deadline through the final sample, for at least the dwell time.</p>
    </div>
    <div className="st-block st-list">
      <div className="st-strip"><h3>Fixed targets</h3><small>{s.outputs.length} / 16 signals</small></div>
      <p>Set a target and a meaningful scale for each signal. Divide each difference by its scale, then take the Euclidean length across signals.</p>
      {s.outputs.map((o,i)=><div key={i} className="rr-target">
        <Menu label={"Signal "+(i+1)} value={o.path} options={signals.filter(v=>v.value===o.path||!s.outputs.some(x=>x.path===v.value))}
          choose={path=>modify(d=>d.resilience.outputs[i]=output(path))}/>
        <Numeric label={"Target "+(i+1)+" · "+o.unit} value={o.target} change={v=>modify(d=>d.resilience.outputs[i].target=v)}/>
        <Numeric label={"Scale "+(i+1)} value={o.scale} change={v=>modify(d=>d.resilience.outputs[i].scale=v)}/>
        <Tool disabled={s.outputs.length===1} title={"Remove signal "+(i+1)} onClick={()=>modify(d=>d.resilience.outputs.splice(i,1))}><Dismiss/></Tool>
      </div>)}
      <div className="st-actions"><Action disabled={!free||s.outputs.length>=16} onClick={()=>modify(d=>d.resilience.outputs.push(output(free!.value)))}><Add/> Signal</Action></div>
    </div>
    <div className="st-block st-list">
      <div className="st-strip"><h3>Challenge the leading design</h3>
        <Action aria-pressed={!!c} onClick={()=>modify(d=>{
          if(c)delete d.resilience.challenge;
          else d.resilience.challenge={condition:0,rounds:2,probe:.05,tolerance:.02};
        })}>{c?"Use fixed tests":"Enable challenges"}</Action></div>
      {c?<><div className="rr-fields">
        <Numeric label="Max rounds" value={c.rounds} change={v=>modify(d=>d.resilience.challenge!.rounds=v)}/>
        <Numeric label="Probe fraction" value={c.probe} change={v=>modify(d=>d.resilience.challenge!.probe=v)}/>
        <Numeric label="Probe tolerance (%)" value={c.tolerance*100} change={v=>modify(d=>d.resilience.challenge!.tolerance=v/100)}/>
      </div>
      <Menu label="Operating settings for probes" value={String(c.condition)} options={draft.design.map((_,i)=>({value:String(i),label:"Design case "+(i+1)}))}
        choose={v=>modify(d=>d.resilience.challenge!.condition=Number(v))}/>
      <p>Probe each source in both directions, combine them to find a large response and replay both signs at full scale. Add new failures to the test set before ranking again.</p></>:
        <p>Only the supplied design and reserved cases will run.</p>}
    </div>
  </>;
}

function Designs({draft,modify}:Editor) {
  const {a}=useStudio();
  const options=useChoices().controls.filter(x=>!sections(draft).some(row=>Object.hasOwn(row,x.value)));
  const free=options.find(x=>!draft.axes.some(k=>k.path===x.value));
  const scenarios=a.book.scenarios??[];
  return <div className="st-block st-list">
    <h3>Candidate parameters</h3>
    <p>One value per installation or several separated by commas. Every combination is compared with the unchanged system.</p>
    {draft.axes.map((axis,i)=><div key={i} className="rr-axis">
      <Menu label={"Parameter "+(i+1)} value={axis.path} options={options.filter(x=>x.value===axis.path||!draft.axes.some(k=>k.path===x.value))}
        choose={v=>modify(d=>{d.axes[i].path=v;d.inputs[i]=String(a.controls.get(v));})}/>
      <Field label={"Values "+(i+1)+" · now "+number(a.controls.get(axis.path))} value={draft.inputs[i]}
        onChange={e=>modify(d=>d.inputs[i]=e.target.value)}/>
      <Tool title={"Remove parameter "+(i+1)} onClick={()=>modify(d=>{d.axes.splice(i,1);d.inputs.splice(i,1);})}><Dismiss/></Tool>
    </div>)}
    <div className="st-actions">
      <Action disabled={!free || draft.axes.length>=6} onClick={()=>modify(d=>{
        d.axes.push({path:free!.value,values:[a.controls.get(free!.value)!]});
        d.inputs.push(String(a.controls.get(free!.value)));
      })}><Add/> Parameter</Action>
    </div>
    {!draft.axes.length && <p>Without an adjustable parameter only the baseline is tested.</p>}
    <Menu label="Prefer among passing designs" value={draft.resilience.priority}
      choose={v=>modify(d=>d.resilience.priority=v as typeof draft.resilience.priority)} options={priorities}/>
    {!!scenarios.length && <Menu label="Controller scenario" value={draft.exercise??""}
      options={[{value:"",label:"None"},...scenarios.map(s=>({value:s.id,label:s.name}))]}
      choose={v=>modify(d=>{if(v) d.exercise=v; else {delete d.exercise;delete d.maxEventShift;}})}/>}
    {draft.exercise && <Numeric label="Maximum event shift" value={draft.maxEventShift??a.book.time.dt} change={v=>modify(d=>d.maxEventShift=v)}/>}
  </div>;
}

function Shocks({draft,modify}:Editor) {
  const {a}=useStudio();
  const {vars,controls}=useChoices();
  const sources=draft.resilience.sources;
  const options=vars.filter(x=>a.variables.get(x.value)?.part.kind==="stock");
  const unused=options.find(x=>!sources.some(c=>c.path===x.value));
  const available=controls.filter(x=>!draft.axes.some(k=>k.path===x.value));
  const phases=["design","validation"] as const;
  return <>
    <div className="st-block st-list">
      <h3>Source scales</h3>
      <p>Each source receives a signed amount in physical units. Scales determine the shape of the search. Changing a scale leaves your entered shocks intact.</p>
      {sources.map((x,i)=><div key={i} className="rr-axis">
        <Menu label={"Source "+(i+1)} value={x.path} options={options.filter(o=>o.value===x.path || !sources.some(k=>k.path===o.value))}
          choose={v=>modify(d=>{
            d.resilience.sources[i]=chooseChannel(a,v);
            for(const p of phases) for(const row of d.resilience[p]) row[i]=0;
          })}/>
        <Numeric label={"Source "+(i+1)+" scale · "+x.unit} value={x.scale} change={v=>modify(d=>d.resilience.sources[i].scale=v)}/>
        <Tool disabled={sources.length===1} title={"Remove source "+(i+1)} onClick={()=>modify(d=>{
          d.resilience.sources.splice(i,1);
          for(const p of phases)for(const row of d.resilience[p])row.splice(i,1);
        })}><Dismiss/></Tool>
      </div>)}
      <div className="st-actions"><Action disabled={!unused||sources.length>=8} onClick={()=>modify(d=>{
        d.resilience.sources.push(chooseChannel(a,unused!.value));
        for(const p of phases)for(const row of d.resilience[p])row.push(0);
      })}><Add/> Source</Action></div>
      <small>Replacing a source resets that column to zero.</small>
    </div>
    {phases.map(p=>{
      const title=p==="design"?"Design":"Reserved";
      return <div key={p} className="st-block st-list">
        <h3>{title} cases</h3>
        <p>{p==="design"?"Use zero for an undisturbed source. Each row runs at both steps for every design.":
          "Only the baseline and frozen selection see these cases. Reserve a new direction or change an operating setting. With probes enabled, avoid single-source tests at the probe settings."}</p>
        <div className="rr-scroll">
          <table className="rr-table rr-inputs">
            <thead><tr><th>Case</th>{sources.map((c,i)=><th title={c.path} key={i}>Source {i+1}</th>)}<th/></tr></thead>
            <tbody>{draft.resilience[p].map((row,i)=><tr key={i}>
              <th>{i+1}</th>
              {row.map((x,j)=><td key={j}><Numeric label={title+" "+(i+1)+" source "+(j+1)}
                value={x} change={v=>modify(d=>d.resilience[p][i][j]=v)}/></td>)}
              <td><Tool title={"Remove "+title.toLowerCase()+" case "+(i+1)}
                disabled={p==="design" && draft.design.length===1} onClick={()=>modify(d=>{
                  d.resilience[p].splice(i,1);d[p].splice(i,1);
                  const c=d.resilience.challenge;
                  if(p==="design" && c && i<=c.condition) c.condition=i===c.condition?0:c.condition-1;
                })}><Dismiss/></Tool></td>
            </tr>)}</tbody>
          </table>
        </div>
        <div className="st-actions"><Action disabled={draft[p].length>=32} onClick={()=>modify(d=>{
          d[p].push({});d.resilience[p].push(sources.map(()=>0));
        })}><Add/> {title} case</Action></div>
        {!!draft[p].length && <details>
          <summary>Operating settings · {draft[p].reduce((n,row)=>n+Object.keys(row).length,0)} overrides</summary>
          {draft[p].map((row,i)=>{
            const free=available.find(v=>!Object.hasOwn(row,v.value));
            return <div key={i} className="st-list rr-conditions">
              <div className="st-strip"><h3>{title} {i+1}</h3><Action disabled={!free||Object.keys(row).length>=16}
                onClick={()=>modify(d=>d[p][i][free!.value]=a.controls.get(free!.value)!)}><Add/> Condition</Action></div>
              {Object.entries(row).map(([path,value],j)=><div key={j} className="rr-axis">
                <Menu label={"Condition "+(j+1)} value={path} options={available.filter(x=>x.value===path||!Object.hasOwn(row,x.value))}
                  choose={v=>modify(d=>{delete d[p][i][path]; d[p][i][v]=a.controls.get(v)!;})}/>
                <Numeric label={"Value "+(j+1)} value={value} change={v=>modify(d=>d[p][i][path]=v)}/>
                <Tool title={"Remove condition "+(j+1)} onClick={()=>modify(d=>delete d[p][i][path])}><Dismiss/></Tool>
              </div>)}
            </div>;
          })}
        </details>}
      </div>;
    })}
  </>;
}

export function SearchSetup({value,run,cancel,live}:{value:SearchInput;run:(spec:SearchInput)=>void;cancel?:()=>void;live:boolean}) {
  const {a}=useStudio();
  const [draft,set]=useState(()=>init(value));
  const [section,open]=useState<typeof tabs[number]>("Criteria");
  const [json,type]=useState("");
  const modify:Editor["modify"]=action=>set(prev=>{const d=structuredClone(prev);action(d);return d;});
  const fields={draft,modify};
  const raw=section==="JSON";
  let spec:SearchInput|undefined, plan:ReturnType<typeof resiliencePlan>|undefined, issue="";
  try {
    if(raw) {
      if(json.length>200000)throw new Error("Choose a request under 200,000 characters.");
      spec=parseSearch(JSON.parse(json));
    } else {
      const {inputs,...input}=draft;
      const axes=draft.axes.map(({path},i)=>{
        const strings=inputs[i].trim().split(/[\s,]+/);
        if(strings.some(v=>!v||!Number.isFinite(Number(v))))throw new Error("Enter numbers separated by commas for "+path+".");
        return {path,values:strings.map(Number)};
      });
      spec=parseSearch({...input,axes});
    }
    plan=resiliencePlan(a,spec);
  } catch(e) { issue=message(e).slice(0,300); }
  function tab(next:typeof tabs[number]) {
    if(section===next)return;
    if(next==="JSON") {
      const axes=draft.axes.map(({path},i)=>({path,values:draft.inputs[i].trim().split(/[\s,]+/).map(x=>x&&Number.isFinite(Number(x))?Number(x):x)}));
      type(JSON.stringify(spec??{...draft,axes,inputs:undefined},null,2));
    }
    if(raw && spec)set(init(spec));
    if(raw && !spec)return;
    open(next);
  }
  return <>
    <Head title="Resilience search" detail={live?"Starting with the signed mix from Shock response. Review the fixed targets before running.":"Compare designs, challenge the leader and test the selection on reserved cases."}>
      {cancel && <Action onClick={cancel}>Cancel</Action>}
      <Action onClick={()=>{set(init(value));type("");open("Criteria");}}>Reset</Action>
      <Action primary disabled={!plan} onClick={()=>spec&&run(spec)}>Run search</Action>
    </Head>
    <div className="rr-plan">
      {toggleList(tabs,section,tab,"Search setup")}
      {issue?<span role="alert">{issue}</span>:plan && <span role="status">{plan.designs} designs · Up to {plan.runs} simulations</span>}
    </div>
    <div className="rr-body">
      <div>
        {section==="Criteria"?<Criteria {...fields}/>:section==="Designs"?<Designs {...fields}/>:section==="Shocks"?<Shocks {...fields}/>:
          <div className="st-block st-list">
            <div className="st-strip"><h3>Experiment request</h3>
              <Action disabled={!spec} onClick={()=>saveFile("fabric1-resilience.json",JSON.stringify(spec,null,2))}>Download JSON</Action></div>
            <p>Paste or edit the original request. Use the same system version. Generated cases are added only during the search.</p>
            <Textarea aria-label="Experiment request" value={json} spellCheck={false} rows={20} onChange={e=>type(e.target.value)}/>
          </div>}
      </div>
      <aside>
        <div className="st-block st-list">
          <h3>Run budget</h3>
          <dl className="rr-facts">
            <div><dt>Designs with baseline</dt><dd>{plan?.designs??"—"}</dd></div>
            <div><dt>Initial cases</dt><dd>{spec?.design.length??draft.design.length}</dd></div>
            <div><dt>Reserved cases</dt><dd>{spec?.validation.length??draft.validation.length}</dd></div>
            <div><dt>Max challenges</dt><dd>{plan?.rounds??"—"}</dd></div>
            <div><dt>Runs per challenge</dt><dd>{plan?.perRound??"—"}</dd></div>
            <div><dt>Simulation bound</dt><dd>{plan?.runs??"—"} / 128</dd></div>
            <div><dt>Sample bound</dt><dd>{plan?number(plan.work,true):"—"} / 6M</dd></div>
          </dl>
          {!(spec??draft).validation.length && <p data-warn="true">Without reserved cases this search cannot confirm a change.</p>}
        </div>
        <div className="st-block st-list">
          <h3>Decision rule</h3>
          <p>Meet the system targets and the shock limits at both time steps. Rank using design cases alone. Break ties by the smallest relative change.</p>
          <p>After the ranking is frozen, compare the selection with the baseline under reserved shocks. No automatic changes are made.</p>
          {raw && !spec && <p>Correct the request or use Reset to return to the original settings.</p>}
        </div>
      </aside>
    </div>
  </>;
}
