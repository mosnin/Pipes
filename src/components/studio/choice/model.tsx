"use client";

import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {Field,Menu} from "../controls";
import {useStudio} from "../context";
import {unitOf} from "@/domain/studio/evaluate";
import {paths} from "@/domain/studio/continuous/examples";
import type {Model} from "@/domain/studio/choice/grid";
import {available,second} from "@/domain/studio/choice/template";
import {NumberField,pages,update} from "./fields";

type Props={plan:Model;edit:(m:Model)=>void};
const intervals=["4","8","16","32","64","128","256","512","1024","2048","4096"];
const nextName=(items:{name:string}[],base:string)=>{
  let n=items.length+1;
  while(items.some(x=>x.name===base+n))n++;
  return base+n;
};

export function ModelSetup({plan:p,edit}:Props){
  const {a}=useStudio(),{trial:t,axes,alternatives,probes}=p;
  const {outputs}=paths(a),free=available(a,t);
  const [ai,axis]=useState(0),[ci,choice]=useState(0),[ti,target]=useState(0);
  const i=Math.min(ai,axes.length-1),k=Math.min(ci,alternatives.length-1),j=Math.min(ti,t.targets.length-1);
  const dim=axes[i],option=alternatives[k],limit=t.targets[j];
  const setAxis=(next:typeof dim)=>edit({...p,axes:update(axes,i,next)});
  const setChoice=(next:typeof option)=>edit({...p,alternatives:update(alternatives,k,next)});
  const setLimit=(next:typeof limit)=>edit({...p,trial:{...t,targets:update(t.targets,j,next)}});
  const assigned=(path:string)=>alternatives.some(o=>Object.hasOwn(o.settings,path));
  const spare=free.filter(path=>!axes.some(x=>x.path===path));
  const next=spare.find(path=>!assigned(path));
  const options=spare.filter(path=>!Object.hasOwn(option.settings,path));
  const axisChoices=free.filter(path=>path===dim.path||(!assigned(path)&&spare.includes(path)));
  const units=(path:string)=>a.variables.has(path)?unitOf(a,path):"";
  const model=(path:string)=>{
    const v=a.controls.get(path)!;
    return {path,levels:["base","adjusted"],settings:[v,second(v)]};
  };
  return <>
    <div className="fp-box">
      <h3>Conditions</h3>
      <Menu label="Vary" options={pages(axes.map(x=>x.name))} value={String(i)} choose={v=>axis(+v)}/>
      <Menu label="Input setting" value={dim.path} options={axisChoices} help={units(dim.path)}
        choose={path=>setAxis({...dim,...model(path)})}/>
      <div className="fp-pair">{dim.levels.map((l,h)=><NumberField key={l} label={l} value={dim.settings[h]}
        update={v=>setAxis({...dim,settings:update(dim.settings,h,v)})}/>)}</div>
      <div className="fp-actions">
        {next&&axes.length<6&&<Action onClick={()=>{
          const name=nextName(axes,"input");
          axis(axes.length);
          edit({...p,axes:[...axes,{...model(next),name,observable:true}],probes:{...probes,[name]:{cost:1,delay:1}}});
        }}>Add condition</Action>}
        {axes.length>1&&<Action onClick={()=>{
          const price={...probes};delete price[dim.name];axis(Math.max(0,i-1));
          edit({...p,axes:axes.filter((_,n)=>i!==n),probes:price});
        }}>Remove</Action>}
      </div>
    </div>
    <div className="fp-box">
      <h3>Choices</h3>
      <Menu label="Edit choice" options={pages(alternatives.map(x=>x.name||"Unnamed"))} value={String(k)} choose={v=>choice(+v)}/>
      <div className="fp-pair">
        <Field label="Name" maxLength={64} value={option.name} onChange={e=>setChoice({...option,name:e.target.value})}/>
        <NumberField label="Cost" value={option.cost} update={cost=>setChoice({...option,cost})}/>
      </div>
      {Object.entries(option.settings).map(([path,value])=><div className="fp-stack fp-inset" key={path}>
        <Menu label="Set constant" value={path} options={[path,...options]} choose={key=>{
          const settings={...option.settings};delete settings[path];settings[key]=a.controls.get(key)!;
          setChoice({...option,settings});
        }}/>
        <div className="fp-row">
          <NumberField label={units(path)?"Value · "+units(path):"Value"} value={value} update={v=>setChoice({...option,settings:{...option.settings,[path]:v}})}/>
          <Action onClick={()=>{const settings={...option.settings};delete settings[path];setChoice({...option,settings});}}>Remove</Action>
        </div>
      </div>)}
      {!Object.keys(option.settings).length&&<small>Keep the installed settings with the trial’s fixed inputs.</small>}
      <div className="fp-actions">
        {!!options.length&&<Action onClick={()=>setChoice({...option,settings:{...option.settings,[options[0]]:a.controls.get(options[0])!}})}>Set value</Action>}
        {alternatives.length<12&&<Action onClick={()=>{
          choice(alternatives.length);
          edit({...p,alternatives:[...alternatives,{name:nextName(alternatives,"option"),cost:0,settings:{}}]});
        }}>Add choice</Action>}
        {alternatives.length>2&&<Action onClick={()=>{
          choice(Math.max(0,k-1));edit({...p,alternatives:alternatives.filter((_,n)=>k!==n)});
        }}>Remove choice</Action>}
      </div>
    </div>
    <div className="fp-box">
      <h3>Limits</h3>
      <Menu label="Edit limit" value={String(j)} options={pages(t.targets.map((v,h)=>(h+1)+" · "+v.path))} choose={v=>target(+v)}/>
      <Menu label="Output" options={outputs} value={limit.path} help={units(limit.path)} choose={path=>setLimit({path})}/>
      <div className="fp-pair">
        {(["lo","hi"] as const).map(side=><NumberField key={side} label={side==="lo"?"Minimum":"Maximum"} value={limit[side]}
          update={v=>setLimit({...limit,[side]:Number.isFinite(v)?v:undefined})}/>)}
      </div>
      <div className="fp-actions">
        {t.targets.length<8&&outputs.length>0&&<Action onClick={()=>{
          target(t.targets.length);edit({...p,trial:{...t,targets:[...t.targets,{path:outputs[0]}]}});
        }}>Add limit</Action>}
        {t.targets.length>1&&<Action onClick={()=>{
          target(Math.max(0,j-1));edit({...p,trial:{...t,targets:t.targets.filter((_,n)=>n!==j)}});
        }}>Remove limit</Action>}
      </div>
      <div className="fp-pair">
        <NumberField label={"Duration · "+a.book.time.unit} min={0} value={t.duration} update={duration=>edit({...p,trial:{...t,duration}})}/>
        <Menu label="Intervals" options={intervals} value={String(t.intervals)} choose={v=>edit({...p,trial:{...t,intervals:+v}})}/>
      </div>
      <Menu label="Required coverage" value={p.horizon}
        options={[{value:"through",label:"Through the duration"},{value:"forever",label:"All future time"}]}
        choose={v=>edit({...p,horizon:v==="through"?"through":"forever"})}/>
      <small>{t.inputs.length} held ranges · {t.starts.length} initial ranges · {t.rates.length} varying rates. Edit these in the plan JSON or start from a continuous check.</small>
    </div>
  </>;
}
