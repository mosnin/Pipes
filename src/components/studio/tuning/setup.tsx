"use client";

import {useMemo,useState} from "react";
import {Action} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {ChevronRight,Dismiss} from "@/components/ui/icon";
import {available,type Request} from "@/domain/studio/tuning/bounds";
import {challengeStudy,dispatchGrid,dispatchLimit,dispatchFocus} from "@/domain/studio/tuning/examples";
import type {Tuning} from "@/domain/studio/tuning/search";
import {useStudio} from "../context";
import {Field,Menu,toggleList} from "../controls";
import {n,qty,signed} from "../adjoint/numbers";

export type Setup={request:Request;set:(s:Request)=>void};
type Controls=ReturnType<typeof available>;
type Dial=Request["settings"][number];
type Challenge=NonNullable<Request["design"]>[number];
type Scope="design"|"reserved";
type Editor=Setup&{choices:Controls};
const input=(v:number|undefined)=>v===undefined||!Number.isFinite(v)?"":v;
const options=(items:Controls)=>items.map(x=>({value:x.path,label:x.name+" · "+x.path}));
const replace=<T,>(arr:T[],i:number,v:T)=>arr.map((x,j)=>i===j?v:x);
const remove=<T,>(arr:T[],i:number)=>arr.filter((_,j)=>j!==i);
const size=(v:number)=>v?Number((Math.abs(v)*.25).toPrecision(5)):1;

export function axis(path:string,value:number):Dial{
  const span=size(value);
  return {path,down:span,up:span};
}

function Dials({request,set,choices,r}:{r?:Tuning}&Editor){
  const {settings}=request;
  const [edit,expand]=useState(-1);
  const [path,pick]=useState("");
  const assigned=new Set([...(request.design??[]),...(request.reserved??[])].flatMap(d=>d.values.map(x=>x.path)));
  for(const factor of request.challenge?.factors??[])assigned.add(factor.path);
  const spare=choices.filter(x=>!x.integer&&!assigned.has(x.path)&&!settings.some(s=>s.path===x.path||
    (s.together&&choices.find(v=>v.path===s.path)?.family===x.family)));
  const next=spare.find(x=>x.path===path)??spare[0];
  return <div>
    {settings.map((s,i)=>{
      const current=choices.find(x=>x.path===s.path);
      if(!current)return null;
      const update=(item:Partial<Dial>)=>set({...request,settings:replace(settings,i,{...s,...item})});
      const family=choices.filter(x=>x.family===current.family&&!x.integer);
      const change=r?.deltas[i];
      const open=edit===i;
      return <section key={s.path} className="tu-entry">
        <SurfaceButton surface="studioTuneOption" aria-expanded={open} aria-label={"Edit "+s.path} onClick={()=>expand(open?-1:i)}>
          <span><strong>{current.name}</strong><small>{s.path}{s.together?" · "+family.length+" copies":""}</small></span>
          <span>{n(current.value)}{change!==undefined&&change!==0?" → "+n(current.value+change):null}
            <small>{change!==undefined?signed(change):!s.down?"Up to +"+n(s.up):!s.up?"Down by "+n(s.down):"−"+n(s.down)+" / +"+n(s.up)}</small></span>
          <ChevronRight/>
        </SurfaceButton>
        {open&&<div className="st-block tu-form">
          <small>Current {qty(current.value,current.unit)}. Set the largest change allowed in each direction.</small>
          <div className="tu-fields">
            <Field label="Decrease by" type="number" min={0} value={input(s.down)} onChange={e=>update({down:e.currentTarget.valueAsNumber})}/>
            <Field label="Increase by" type="number" min={0} value={input(s.up)} onChange={e=>update({up:e.currentTarget.valueAsNumber})}/>
          </div>
          {family.length>1&&!family.some(d=>d.path!==s.path&&(assigned.has(d.path)||settings.some(v=>v.path===d.path)))&&<Menu label="Apply change to" value={s.together?"all":"one"} choose={v=>update({together:v==="all"})}
            options={[{value:"one",label:"Only this instance"},{value:"all",label:"All "+family.length+" copies"}]}/>}
          {s.together&&<div>{family.map(v=><div className="tu-line" key={v.path}><small>{v.path}</small>
            <span>{n(v.value)}{change!==undefined?" → "+n(v.value+change):""}</span></div>)}</div>}
          <div className="tu-line"><Action onClick={()=>{set({...request,settings:remove(settings,i)});expand(-1);}}>Remove setting</Action>
            <Action onClick={()=>expand(-1)}>Done</Action></div>
        </div>}
      </section>;
    })}
    {!settings.length&&<p className="st-block">Choose the settings this study may change. Keep demands, measurements and protected limits fixed.</p>}
    <div className="st-block tu-form">
      {!!next&&settings.length<12&&<>
        <Menu label="Adjustable setting" value={next.path} options={options(spare)} choose={pick}/>
        <div className="tu-line"><small>Current {qty(next.value,next.unit)}</small><Action onClick={()=>{
          set({...request,settings:[...settings,axis(next.path,next.value)]});expand(settings.length);pick("");
        }}>Add setting</Action></div>
      </>}
      <Feedback request={request} set={set}/>
      <Field label="Maximum rounds" type="number" step={1} min={1} max={32} value={input(request.rounds??12)}
        onChange={e=>set({...request,rounds:e.currentTarget.valueAsNumber})}/>
      <small>Up to 12 continuous settings. Each range starts from the original value. The simulation budget can end the search earlier.</small>
    </div>
  </div>;
}

function Targets({request,set}:Setup){
  const {a}=useStudio();
  const targets=request.targets??[];
  const [next,choose]=useState(-1);
  const unused=a.goals.map((g,i)=>({value:String(i),label:g.name+" · "+g.variable})).filter(g=>!targets.some(t=>String(t.goal)===g.value));
  const goal=unused.some(x=>x.value===String(next))?next:Number(unused[0]?.value);
  return <div className="st-block tu-form">
    <p>Every saved limit stays in force. Tighten a limit or set a target for an unbounded reading in this study.</p>
    {targets.map((x,i)=>{
      const g=a.goals[x.goal];
      return <div className="tu-extra tu-form" key={x.goal}>
        <div className="tu-line"><strong>{g.name}</strong><Action onClick={()=>set({...request,targets:remove(targets,i)})}>Remove</Action></div>
        <div className="tu-fields">{(["min","max"] as const).map(key=><Field key={key} type="number" label={key==="min"?"Minimum":"Maximum"}
          value={input(x[key])} placeholder={g[key]===undefined?"None":n(g[key])}
          onChange={e=>set({...request,targets:replace(targets,i,{...x,[key]:e.target.value===""?undefined:e.currentTarget.valueAsNumber})})}/>)}</div>
        <small>{g.variable} · Applies to every case</small>
      </div>;
    })}
    {unused.length>0&&targets.length<16&&<>
      <Menu label="Saved measurement" value={String(goal)} choose={v=>choose(Number(v))} options={unused}/>
      <div><Action onClick={()=>set({...request,targets:[...targets,{goal,min:a.goals[goal].min,max:a.goals[goal].max}]})}>Add target</Action></div>
    </>}
    {!a.goals.length&&<small>Add a measurement in the system editor first.</small>}
  </div>;
}

export function promote(request:Request,index:number):Request{
  const cases=request.reserved??[];
  return {...request,reserved:remove(cases,index),design:[...request.design??[],cases[index]]};
}

function Conditions({request,set,choices}:Editor){
  const {a}=useStudio();
  const [open,edit]=useState("");
  const exclude=new Set(request.settings.flatMap(s=>s.together?
    choices.filter(x=>x.family===choices.find(v=>v.path===s.path)?.family).map(x=>x.path):[s.path]));
  const free=choices.filter(x=>!exclude.has(x.path)&&!x.integer);
  const add=(scope:Scope,custom?:Challenge)=>{
    const list=request[scope]??[],d=free[0];
    const item=custom??{name:(scope==="design"?"Design ":"Reserved ")+(list.length+1),
      values:[{path:d.path,value:d.value+size(d.value)}]};
    set({...request,[scope]:[...list,item]});
    edit(scope+list.length);
  };
  const section=(scope:Scope)=>{
    const design=scope==="design",label=design?"Design":"Reserved";
    const list=request[scope]??[];
    return <section className="tu-extra">
      <div className="st-block tu-form">
        <div className="tu-line"><h3>{label} cases</h3>
          <Action disabled={!free.length||list.length>=(design?4:8)} onClick={()=>add(scope)}>Add {design?"design":"reserved"} case</Action></div>
        <small>{design?"The search uses the base system and these inputs together.":"Run only after the settings are frozen. A failure blocks the change."}</small>
      </div>
      {list.map((d,i)=>{
        const id=scope+i,editing=open===id;
        const update=(v:Partial<Challenge>)=>set({...request,[scope]:replace(list,i,{...d,...v})});
        const spare=free.filter(x=>!d.values.some(v=>v.path===x.path));
        return <section className="tu-entry" key={id}>
          <SurfaceButton surface="studioTuneOption" aria-label={"Edit case "+d.name} aria-expanded={editing} onClick={()=>edit(editing?"":id)}>
            <span><strong>{d.name}</strong><small>{d.values.map(x=>x.path+" = "+n(x.value)).join(", ")}</small></span>
            <span>{d.values.length} {d.values.length===1?"input":"inputs"}</span><ChevronRight/>
          </SurfaceButton>
          {editing&&<div className="st-block tu-form">
            <Field label="Case name" maxLength={64} value={d.name} onChange={e=>update({name:e.target.value})}/>
            {d.values.map((x,j)=>{
              const change=(path:string,value:number)=>update({values:replace(d.values,j,{path,value})});
              const at=choices.find(v=>v.path===x.path)!;
              return <div className="tu-extra tu-form" key={j}>
                <Menu label={"Input "+(j+1)} options={options([at,...spare])} value={x.path} choose={path=>{
                  const v=choices.find(q=>q.path===path)!.value;
                  change(path,v+size(v));
                }}/>
                <Field label={"Test value "+(j+1)} type="number" value={input(x.value)} onChange={e=>change(x.path,e.currentTarget.valueAsNumber)}/>
                <div className="tu-line"><small>Original {qty(at.value,at.unit)}</small>
                  {d.values.length>1&&<Action onClick={()=>update({values:remove(d.values,j)})}>Remove input</Action>}</div>
              </div>;
            })}
            <div className="st-actions">
              {spare.length>0&&d.values.length<16&&<Action onClick={()=>update({values:[...d.values,
                {path:spare[0].path,value:spare[0].value+size(spare[0].value)}]})}>Add input</Action>}
              <Action onClick={()=>{set({...request,[scope]:remove(list,i)});edit("");}}>Remove case</Action>
              <Action onClick={()=>edit("")}>Done</Action>
            </div>
            {!design&&(request.design?.length??0)<4&&<div><Action onClick={()=>{edit("");set(promote(request,i));}}>Use for design</Action></div>}
            {design&&(request.reserved?.length??0)<8&&<div><Action onClick={()=>add("reserved",{name:"Midpoint "+(i+1),
              values:d.values.map(x=>({...x,value:(a.controls.get(x.path)!+x.value)/2}))})}>Reserve midpoint</Action></div>}
          </div>}
        </section>;
      })}
    </section>;
  };
  return <div>
    {!free.length&&<p className="st-block">Every available input is already being tuned. Remove a setting or change one instance to free an input for test cases.</p>}
    {section("design")}{section("reserved")}
    <p className="st-block">{a.book.scenarios?.length?"The base and all saved scenarios are always checked. ":"The base is always checked. "}Each case runs at the original step and half step.</p>
  </div>;
}

function Feedback({request,set}:Setup){
  return <>
    <Menu label="Feedback stability" value={request.stability??"skip"} options={[
      {value:"skip",label:"Time window only"},{value:"observe",label:"Report decay"},
      {value:"required",label:"Require decay"}
    ]} choose={v=>{
      const s={...request};
      if(v==="observe"||v==="required")s.stability=v;
      else delete s.stability;
      set(s);
    }}/>
    {request.stability&&<small>Checks all interconnected states at fixed settings. {request.stability==="required"?
      "A growing, persistent or unverified mode blocks the draft.":"The result is advisory. A growing mode can still meet time-window targets."}</small>}
  </>;
}

function Stress({request,set,choices,choose}:Editor&{choose:(t:Tab)=>void}){
  const {a}=useStudio();
  const example=challengeStudy(a),grid=request.challenge;
  const [path,pick]=useState("");
  const tuned=new Set(request.settings.flatMap(s=>{
    const family=choices.find(x=>x.path===s.path)?.family;
    return s.together?choices.filter(x=>x.family===family).map(x=>x.path):[s.path];
  }));
  const factors=grid?.factors??[];
  const spare=choices.filter(c=>!tuned.has(c.path)&&!factors.some(f=>f.path===c.path));
  const next=spare.find(x=>x.path===path)??spare[0];
  const combinations=factors.reduce((s,x)=>s*x.values.length,1)-
    Number(factors.every(x=>x.values.includes(a.controls.get(x.path)!)));
  const retry=Math.max(0,4-(request.design?.length??0));
  function change(items:typeof factors,n=grid?.refinements??2){
    const copy={...request};
    if(items.length)copy.challenge={factors:items,refinements:n};
    else delete copy.challenge;
    set(copy);
  }
  return <>
    <section className="st-block tu-form">
      <div className="tu-line"><h3>Operating conditions</h3>{!!grid&&<small data-alert={combinations>16||combinations<1}>
        {combinations} of 16</small>}</div>
      <Feedback request={request} set={set}/>
      <p>Test every combination. After a miss the search can add the worst case to the design and start again.</p>
      {example===dispatchGrid?<div className="st-actions">
        <Action onClick={()=>set(dispatchGrid)}>Two regions</Action>
        <Action onClick={()=>set(dispatchLimit)}>Wider test</Action>
        <Action onClick={()=>set(dispatchFocus)}>Focus on corners</Action>
      </div>:example&&<div><Action onClick={()=>set(example)}>Load crane test</Action></div>}
      {example&&<small>Choosing an example replaces the current study inputs.</small>}
    </section>
    {factors.map((factor,i)=>{
      const c=choices.find(x=>x.path===factor.path)!;
      const changeValues=(values:number[])=>change(replace(factors,i,{...factor,values}));
      return <section key={factor.path} className="st-block tu-form">
        <div className="tu-line"><h3>Input {i+1} · {c.name}</h3><small>Base {qty(c.value,c.unit)}</small></div>
        <small>{c.path}</small>
        <div className="tu-values">{factor.values.map((v,k)=>{
          const label="Input "+(i+1)+" · Value "+(k+1);
          return <div key={k} className="tu-factor">
            <Input density="compact" aria-label={label} title={label} type="number" step="any" value={input(v)}
              onChange={e=>changeValues(replace(factor.values,k,e.currentTarget.valueAsNumber))}/>
            {factor.values.length>1&&<SurfaceButton surface="studioLevelRemove" aria-label={"Remove "+label} title="Remove value"
              onClick={()=>changeValues(remove(factor.values,k))}><Dismiss aria-hidden="true"/></SurfaceButton>}
          </div>;
        })}</div>
        <div className="st-actions">
          {factor.values.length<17&&<Action onClick={()=>changeValues([...factor.values,NaN])}>Add value</Action>}
          <Action onClick={()=>change(remove(factors,i))}>Remove input</Action>
        </div>
      </section>;
    })}
    {next&&factors.length<6?<section className="st-block tu-form">
      <Menu label="Challenge input" options={options(spare)} value={next.path} choose={pick}/>
      <div><Action onClick={()=>{
        const step=next.integer?1:size(next.value);
        change([...factors,{path:next.path,values:[next.value,next.value+step]}]);
      }}>Add challenge input</Action></div>
    </section>:!factors.length&&<p className="st-block">Keep one adjustable input separate from the settings being tuned.</p>}
    {grid&&<section className="st-block tu-form">
      <Field label="Maximum revisions" type="number" step={1} min={0} max={4}
        value={input(grid.refinements??2)} onChange={e=>change(factors,e.currentTarget.valueAsNumber)}/>
      <p>Room for {retry} more design {retry===1?"case":"cases"}. Set zero to test the original search without revisions.</p>
      <p data-alert={!request.reserved?.length}>Keep a separate case in reserve. Only the frozen design sees the reserved test and the half step.</p>
      <div className="st-actions"><Action onClick={()=>choose("Cases")}>Review cases</Action>
        <Action onClick={()=>change([])}>Remove grid</Action></div>
    </section>}
  </>;
}

export function SetupPane({request,set,r,section,choose}:Setup&{r?:Tuning;section:Tab;choose:(t:Tab)=>void}){
  const {a}=useStudio(),choices=useMemo(()=>available(a),[a]);
  return <section className="tu-settings" aria-label="Study inputs">
    {toggleList(["Settings","Targets","Cases","Stress"] as const,section,choose,"Study inputs")}
    {section==="Stress"?<Stress {...{request,set,choices,choose}}/>:section==="Settings"?<Dials {...{request,set,choices,r}}/>:section==="Cases"?
      <Conditions {...{request,set,choices}}/>:<Targets {...{request,set}}/>}
  </section>;
}
export type Tab="Settings"|"Targets"|"Cases"|"Stress";
