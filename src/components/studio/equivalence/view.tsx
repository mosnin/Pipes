"use client";
import {useRef,useState} from "react";
import {Action} from "@/components/cloud/ui";
import {bytes} from "@/domain/studio/equivalence/record";
import {CheckTabs} from "../checks";
import {Head,saveFile,toggleList} from "../controls";
import {useStudio} from "../context";
import {reason} from "../diagnosis/use-lab";
import {TestPlan} from "../diagnosis/view";
import {Editor} from "./editor";
import {Detail,Matrix} from "./panels";
import {initial,useComparison} from "./use-comparison";
import type {Ready} from "./types";
import "./match.css";

export function MatchView({fixed,switching}:{fixed:()=>void;switching:()=>void}){
  const {a}=useStudio();
  const {busy,data,run,warn,cancel,issue}=useComparison();
  const [edit,configure]=useState<Ready|null>(null);
  const [tests,design]=useState<Ready>();
  const [proof,show]=useState(false);
  const input=useRef<HTMLInputElement>(null);
  const editing=data?edit===data:!busy;
  const report=data?.file.report;
  const overview=data?ruler(data):"Two designs · one matched disturbance";
  const choose=(value:string)=>{
    if(value==="Candidate")configure(data??null);
    else {configure(null);show(value==="Proof");}
    warn("");
  };
  const select=(i:number,j:number,durations?:number[])=>{
    if(data)run({kind:"inspect",file:data.file,input:i,reading:j,durations});
  };
  if(tests)return <TestPlan comparison={tests} back={()=>design(undefined)}/>;
  return <div className="st-scroll iv eq" aria-busy={!!busy}>
    <CheckTabs/>
    <Head title="Response comparison" detail={overview}>
      <Action onClick={fixed}>Fixed settings</Action>
      <Action onClick={switching}>Regime changes</Action>
      {data&&!editing&&<Action disabled={!!busy} onClick={()=>{const issue=reason(data);if(issue)warn(issue);else design(data);}}>Plan experiments</Action>}
      <input hidden ref={input} type="file" accept=".json" aria-label="Response check" disabled={!!busy} onChange={async e=>{
        const f=e.target.files?.[0];e.target.value="";
        if(!f)return;
        if(f.size>bytes)return warn("Use a response check under 512 KiB.");
        try{run({kind:"open",text:await f.text()});}
        catch{warn("Could not read the response check.");}
      }}/>
      <Action disabled={!!busy} onClick={()=>input.current?.click()}>Open check</Action>
      {data&&!editing&&<Action disabled={!!busy} onClick={()=>saveFile("response-check.json",JSON.stringify(data.file))}>Export check</Action>}
    </Head>
    {data&&<div className="iv-nav">
      {toggleList(["Comparison","Proof","Candidate"] as const,editing?"Candidate":proof?"Proof":"Comparison",choose,"Response review")}
      {report&&!editing&&<span role="status">
        <strong className={report.different?"eq-shift":"eq-equal"}>{report.different} of {report.total} differ</strong>
        {report.onlyAfterSwitch>0&&<span> · {report.onlyAfterSwitch} only after switching</span>}
      </span>}
    </div>}
    {!!busy&&<div className="st-strip" role="status">Verifying responses…<Action onClick={cancel}>Cancel</Action></div>}
    {!!issue&&<div role="alert" className="iv-warning">{issue}{data&&!editing?" Showing the previous result.":""}</div>}
    {editing&&<Editor base={data?.file.plan??initial(a)} busy={!!busy}
      run={plan=>{show(false);run({kind:"compare",plan});}}/>}
    {!editing&&data&&<div className="eq-layout">
      <Matrix data={data} busy={!!busy} pick={select}/>
      <Detail data={data} key={[data.file.expected,data.input,data.reading,JSON.stringify(data.timed.trace?.visits)].join(".")}
        proof={proof} busy={!!busy} run={times=>select(data.input,data.reading,times)}/>
    </div>}
  </div>;
}
function ruler(r:Ready){
  return r.sources.length+" inputs · "+r.readings.length+" readings · "+r.modes.length+(r.modes.length===1?" regime":" regimes");
}
