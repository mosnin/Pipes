"use client";

import {calculation} from "@/components/studio/calculation";

import { useEffect, useMemo, useRef, useState } from "react";
import { Action, CloudLink } from "@/components/cloud/ui";
import { Download } from "@/components/ui/icon";
import { sameContent } from "@/domain/studio/composition";
import { packingChanges, packingNetwork } from "@/domain/studio/examples/packing";
import { changeSpec, type Packet } from "@/domain/studio/contributions/model";
import { Head, saveFile, toggleList } from "../controls";
import { useStudio } from "../context";
import { draft, Editor, price, type Draft } from "./editor";
import { Breakdown, Summary, tabs, type Tab } from "./report";
import type { Job, Reply } from "./worker";
import "./contributions.css";

const example=changeSpec.parse(packingChanges);

export function Contributions() {
  const {a,active,exercise,change,keepTransition}=useStudio();
  const sample=useMemo(()=>sameContent(a.book,packingNetwork()),[a.book]);
  const [data,set]=useState<Draft>(()=>draft(sample?example:{
    changes:{},target:active||a.goals[0]?.variable||a.controls.keys().next().value||"",
    hierarchy:"nested",reading:"end",tolerance:.005,...(exercise?{exercise}:{})
  }));
  const [page,visit]=useState<Tab>(sample?"Parts":"Settings");
  const [file,keep]=useState<Packet>();
  const [job,start]=useState<Job|null>(sample?{spec:example}:null);
  const [count,mark]=useState(0);
  const [issue,warn]=useState("");
  const [notice,note]=useState("");
  const picker=useRef<HTMLInputElement>(null);
  const {quote,error}=useMemo(()=>price(a,data),[a,data]);
  const [runningTotal,total]=useState(0);
  const busy=!!job;
  const r=file?.report;
  const edit=(next:Draft)=>{set(next);keep(undefined);note("");warn("");};
  const compare=(verify?:File)=>{
    if(!quote?.runnable||busy)return;
    if(verify&&verify.size>16*1024*1024)return warn("Choose a review up to 16 MiB.");
    warn("");note("");mark(0);total(quote.cases);start({spec:quote.spec,file:verify});
  };
  useEffect(()=>{
    if(!job)return;
    let live=true;
    const worker=calculation<Reply>(()=>new Worker(new URL("./worker.ts",import.meta.url),{type:"module"}));
    worker.onmessage=({data:v}:MessageEvent<Reply>)=>{
      if(!live)return;
      if("progress" in v){mark(v.progress);return;}
      if("error" in v){warn(v.error);visit("Settings");}
      else {
        keep(v.evidence);
        if(v.verified===false)warn("The file differs from this replay. Only the locally computed result is shown.");
        if(v.verified===true)note("File matches the open system, settings and every replayed result.");
        visit("Parts");
      }
      start(null);
    };
    worker.onerror=reason=>{if(live){warn(reason);start(null);visit("Settings");}};
    worker.start({book:a.book,job});
    return ()=>{live=false;worker.terminate();};
  },[job,a.book]);
  const ready=r?.status==="complete";
  const choose=(next:Tab)=>{
    if(next==="Settings"||ready)visit(next);
    else if(!busy)visit("Settings");
  };
  return <div className="st-scroll cc-board" aria-busy={busy}>
    <Head title="Explain change" detail="Compare installed settings and trace a result through nested systems.">
      <Action disabled={busy||!quote?.runnable} onClick={()=>{
        if(quote){keepTransition({book:a.book,spec:quote.spec});change("Transition");}
      }}>Plan changes</Action>
      <Action onClick={()=>change("Behavior")}>Behavior</Action>
      <input hidden type="file" accept=".json" aria-label="Saved comparison" ref={picker}
        disabled={busy} onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)compare(f);}}/>
      <Action disabled={busy||!quote?.runnable} onClick={()=>picker.current?.click()}>Check file</Action>
      <Action disabled={!file||busy} onClick={()=>file&&saveFile("contributions-"+file.request.slice(4,14)+".json",JSON.stringify(file))}>
        <Download/>Export review</Action>
    </Head>
    {issue&&<div className="cc-issue cc-flex"><p role="alert">{issue}</p><Action onClick={()=>warn("")}>Dismiss</Action></div>}
    {notice&&<div className="cc-issue cc-flex"><p role="status">{notice}</p><Action onClick={()=>note("")}>Dismiss</Action></div>}
    {!a.controls.size?<div className="cc-notes"><h3>Add a parameter to compare settings</h3>
      <p>Use a measured part and at least one adjustable constant. Try the packing network to compare two sites and a shared carrier.</p>
      <div className="cc-flex"><Action onClick={()=>change("Build")}>Edit system</Action>
        <CloudLink href="/studio?example=packing&view=contributions">Packing network</CloudLink></div></div>:
      busy?<div className="cc-flex cc-bordered">
        <span role="status">Replaying {count} of {runningTotal||quote?.cases} cases at two step sizes…</span>
        <Action onClick={()=>{start(null);visit(file?"Parts":"Settings");}}>Stop</Action>
      </div>:
      <>
        {ready&&<Summary r={r} visit={visit}/>}
        {ready&&toggleList(tabs,page,choose,"Contribution views")}
        {page==="Settings"||!r?<Editor data={data} set={edit} compare={()=>compare()} quote={quote} error={error}
          reset={sample?()=>edit(draft(example)):undefined}/>:
          ready?<Breakdown key={file?.digest} r={r} page={page} visit={visit}/>:
          <div className="cc-notes" role="status">
            <h3>Comparison held · {r.count} of {r.quote.cases} cases evaluated</h3>
            <p>{r.message} No shares were assigned.</p>
            {r.active&&<p>{r.active.length?"Changed in this case":"Baseline"} {r.active.join(", ")}</p>}
            <Action onClick={()=>visit("Settings")}>Edit settings</Action>
          </div>}
      </>}
  </div>;
}
