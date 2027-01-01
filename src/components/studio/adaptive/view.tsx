"use client";
import {useRef,useState} from "react";
import {useCloud} from "@/components/cloud/data";
import {useShell} from "@/components/shell/preferences";
import {Action,canEdit} from "@/components/cloud/ui";
import {sameContent} from "@/domain/studio/composition";
import {declared,inherited} from "@/domain/studio/invariance/declarations";
import {standardDesign} from "@/domain/studio/adaptive/partition";
import {bytes} from "@/domain/studio/adaptive/record";
import type {Adaptive} from "@/domain/studio/format";
import {useStudio} from "../context";
import {Head,saveFile,toggleList} from "../controls";
import {CheckTabs} from "../checks";
import {fraction} from "../invariance/display";
import {usePolicy} from "./use-policy";
import {Tree} from "./tree";
import {Readings} from "./readings";
import {PlanEditor} from "./editor";
import {Refresh} from "./refresh";
import {Replay} from "./replay";
import "../invariance/limits.css";
import "./policy.css";

const views=["Tree","Readings","Refresh","Replay","Plan"] as const;
type View=typeof views[number];
export function AdaptiveView(){
  const {a,change}=useStudio();
  const {data,issue,busy,warn,cancel,run}=usePolicy();
  const {guest}=useCloud();
  const {role}=useShell();
  const [exact,show]=useState(false);
  const [tab,select]=useState<View>("Tree");
  const [sent,mark]=useState<Adaptive>();
  const file=useRef<HTMLInputElement>(null);
  const p=data?.policy;
  const stored=!!(p&&sameContent(p.design,a.book.adaptive));
  const mounted=(()=>{
    try{return declared(a)?inherited(a).spec:undefined;}catch{return;}
  })();
  const spec=data?.file.spec??mounted;
  const allowed=(guest||canEdit(role))&&!!mounted;
  const active=tab==="Plan"&&sent&&p&&sameContent(p.design,sent)&&!busy&&!issue?"Tree":tab;
  const visit=(v:View)=>{select(v);mark(undefined);warn("");};
  const check=(design:Adaptive)=>{mark(design);run({kind:"check",design});};
  const available=spec?.tune;
  const plan=p?.design??a.book.adaptive??(mounted?standardDesign(a):undefined);
  const title=p?.status==="fixed"?"Fixed setting":p?.status==="adaptive"?"Adaptive":"Unresolved";
  return <div className="st-scroll iv ac" aria-busy={!!busy}>
    <CheckTabs/>
    <Head title="Adaptive control" detail={data?p!.setting.name+" · "+p!.sensors.length+(p!.sensors.length===1?" sensor":" sensors")+" · "+(stored?"Current plan":"Trial plan"):"Choose a shared setting from imperfect readings."}>
      <Action disabled={!!busy} onClick={()=>change("Invariance")}>Operating limits</Action>
      <input hidden type="file" ref={file} aria-label="Policy file" accept=".json,application/json" onChange={async e=>{
        const chosen=e.target.files?.[0];
        e.target.value="";
        if(!chosen)return;
        if(chosen.size>bytes)return warn("Choose a policy replay up to 512 KiB.");
        try{const text=await chosen.text();visit("Tree");run({kind:"restore",text});}catch{warn("Could not open this file.");}
      }}/>
      <Action disabled={!!busy} onClick={()=>file.current?.click()}>Open policy</Action>
      {data&&<Action disabled={!!busy} onClick={()=>saveFile("policy-"+data.file.expected.slice(4,12)+".json",JSON.stringify(data.file,null,2))}>Export policy</Action>}
      {allowed&&data&&!stored&&!!p?.leaves&&<Action disabled={!!busy} primary onClick={()=>run({kind:"draft",file:data.file})}>Keep in draft</Action>}
    </Head>
    {busy&&<div className="st-strip" role="status">Checking policy… <Action onClick={cancel}>Cancel</Action></div>}
    {issue&&<p role="alert" className="iv-warning">{issue}{data?" Showing the last completed policy.":""}</p>}
    {p&&<dl className="iv-facts" aria-live="polite">
      <div data-bad={!p.nodes.length}><dt>Policy</dt><dd>{title}</dd></div>
      <div><dt>Terminal decisions</dt><dd>{p.leaves}</dd></div>
      <div><dt>Worst read cost</dt><dd>{p.cost??"—"}</dd></div>
      <div><dt>Refresh within</dt><dd>{p.depth||!p.leaves?fraction(p.horizon,exact)+" "+p.timeUnit:"No readings"}</dd></div>
    </dl>}
    {!available&&!busy&&<div className="iv-note">Define the operating limits first. Choose a shared setting, add stock limits and identify the inputs that can vary.
      <div className="st-actions"><Action onClick={()=>change("Invariance")}>Define limits</Action>
        <a href="https://docs.admetos.si/pipes/lab#/studio?example=adaptive&view=adaptive" target="_blank" rel="noopener noreferrer">Open adaptive cooling</a></div>
    </div>}
    {available&&plan&&<>
      {data&&<div className="iv-nav">
        {toggleList(views,active,visit,"Policy analysis")}
        <Action aria-pressed={exact} onClick={()=>show(!exact)}>{exact?"Decimals":"Fractions"}</Action>
      </div>}
      {(!data||active==="Plan")&&(!busy||!!sent)&&<PlanEditor key={data?.file.expected??"plan"} design={sent??plan} inputs={spec!.inputs}
        timeUnit={a.book.time.unit} busy={!!busy} submit={check}/>}
      {data&&p&&<div key={data.file.expected}>
        {active==="Tree"&&<Tree p={p} exact={exact} edit={()=>visit("Plan")} tryRead={()=>visit("Readings")}/>}
        {active==="Readings"&&<Readings p={p} exact={exact}/>}
        {active==="Refresh"&&<Refresh data={data} exact={exact} busy={!!busy} run={grid=>run({kind:"sweep",file:data.file,grid})}
          test={horizon=>{visit("Tree");check({...p.design,horizon});}}/>}
        {active==="Replay"&&(p.leaves?<Replay data={data} paths={spec!.stocks.map(q=>q.path)} busy={!!busy}
          run={options=>run({kind:"compare",file:data.file,options})} exact={exact}/>:<p className="iv-note">A covering policy is required for replay.</p>)}
      </div>}
    </>}
  </div>;
}
