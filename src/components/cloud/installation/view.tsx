"use client";

import {useEffect,useMemo,useRef,useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {saveFile} from "@/components/studio/controls";
import {Action,CloudTitle,Jump,Notice} from "../ui";
import {assess} from "@/domain/product/contracts/impact";
import {manifest,observe,readDeclaration,readDiscovery,type Receipt} from "@/domain/product/contracts/evidence";
import baseline from "@/domain/product/contracts/pipes-2026-12-22.json";
import type {Objective} from "@/domain/product/contracts/portfolio";
import type {AssignmentBook,Inventory} from "../../../../integrations/fabric1/assignment.mjs";
import {Coverage,Details} from "./coverage";
import {Plan} from "./plan";
import "./view.css";

const sourceTitles={candidate:"This build",baseline:"Reference manifest",file:"Imported manifest",public:"Public check"};
const screens=["Review plan","Skills","Areas","Contracts"] as const;
const when=(v:number)=>new Date(v).toISOString().slice(0,16).replace("T"," ")+" UTC";
const reference=()=>observe(baseline,{source:"baseline",at:Date.parse("2026-12-22T22:18:58Z"),accounts:"unchecked",service:"unchecked"});

async function json(file:File){
  if(file.size>262144)throw Error("Choose a JSON file of up to 256 KiB.");
  try{return JSON.parse(await file.text());}
  catch{throw Error("This file could not be read as JSON.");}
}

export function Installation({book}:{book:AssignmentBook}){
  const [file,select]=useState<Receipt>();
  const [listing,attach]=useState<Inventory>();
  const [error,report]=useState("");
  const [busy,working]=useState(true);
  const [view,open]=useState<typeof screens[number]>("Review plan");
  const [request,update]=useState<Objective>({mode:"task",includeChanges:false,required:[],limit:4});
  const {mode,required}=request;
  const toggle=(v:string)=>update({...request,required:required.includes(v)?required.filter(s=>s!==v):[...required,v]});
  const stamp=useRef(0);
  const declaration=useRef<HTMLInputElement>(null),catalog=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    const id=++stamp.current;
    let active=true;
    reference().then(value=>{if(active&&id===stamp.current)select(value);})
      .catch(()=>{if(active&&id===stamp.current)report("Cannot compare manifests. Open this page securely over HTTPS.");})
      .finally(()=>{if(active&&id===stamp.current)working(false);});
    return ()=>{active=false;};
  },[]);
  async function load(which:"candidate"|"reference"|"file"|"catalog",input?:File){
    const id=++stamp.current;
    working(true);report("");
    try{
      if(which==="catalog"){
        const value=await readDiscovery(await json(input!),book,Date.now());
        if(id===stamp.current)attach(value);
      }else{
        const value=which==="file"?await readDeclaration(await json(input!),Date.now()):
          which==="reference"?await reference():await observe(manifest,{source:"candidate",at:Date.now(),accounts:"unchecked",service:"unchecked"});
        if(id===stamp.current){select(value);attach(undefined);}
      }
    }catch(err){
      if(id===stamp.current)report((err instanceof Error?err.message:"Check this report.")+" Previous comparison retained.");
    }finally{if(id===stamp.current)working(false);}
  }
  const impact=useMemo(()=>file?assess(book,file,listing):undefined,[book,file,listing]);
  const status=listing?"Declared and observed":"Declared";
  return <div className="fci">
    <CloudTitle title="Installation coverage" subline="Compare a Fabric1 manifest with this build. Add an agent listing to check visibility.">
      <Jump href="/map?view=product">Product map</Jump>
      <a className="cloud-action" target="_blank" rel="noreferrer" href="https://docs.admetos.si/pipes/installation-coverage">Guide</a>
    </CloudTitle>
    <div className="fci-source">
      <div className="fci-line">
        <div className="fci-line-head">
          <h3>{file?sourceTitles[file.source]:"Manifest"}</h3>{file&&<small>{when(file.at)} · {file.reference.slice(0,12)}</small>}
        </div>
        <div className="cloud-actions">
          <input hidden ref={declaration} type="file" aria-label="Declaration file" accept=".json,application/json"
            onChange={e=>{const next=e.target.files?.[0];e.target.value="";if(next)void load("file",next);}}/>
          <input hidden ref={catalog} type="file" aria-label="Discovery report" accept=".json,application/json"
            onChange={e=>{const next=e.target.files?.[0];e.target.value="";if(next)void load("catalog",next);}}/>
          <Action disabled={busy} onClick={()=>load(file?.source==="baseline"?"candidate":"reference")}>
            {file?.source==="baseline"?"Compare this build":"Use reference"}
          </Action>
          <Action disabled={busy} onClick={()=>declaration.current?.click()} primary>Import manifest</Action>
          {listing?<Action disabled={busy} onClick={()=>{attach(undefined);report("");}}>Remove listing</Action>:
            <Action disabled={busy||!file} onClick={()=>catalog.current?.click()}>Add agent listing</Action>}
        </div>
      </div>
      {file&&<div className="fci-line">
        <div>
          {file.source==="baseline"?"Saved release · e194e7b4 · No live connection":file.source==="candidate"?"Self-comparison · No live connection":
            file.source==="public"?"Accounts discovery "+file.accounts+" · Sign-in configuration "+file.service:"Local comparison · No live connection"}
          {file.source==="public"&&(file.accounts!=="matched"||file.service!=="matched")&&<p className="fci-warning">Verify sign-in before enabling agents.</p>}
          {listing&&<div>{listing.source} listing · {listing.matched} of {listing.required} · {when(listing.checkedAt)}</div>}
        </div>
        <details>
          <summary>Evidence and export</summary>
          <p>Import a Fabric1 registration or the JSON output of the public deployment check. An agent listing is a catalog check made with this kit. Changing the manifest clears the listing.</p>
          <p>Files stay in this tab. Reports are unsigned. Check the source, date, account, access limits and a scoped call independently. Only the manifest comparison is exported.</p>
          <code>{file.reference}</code>
          <Action onClick={()=>saveFile("fabric1-installation.json",JSON.stringify(file,null,2))}>Export comparison</Action>
        </details>
      </div>}
      {busy&&<small role="status">Checking declarations…</small>}
      {error&&<Notice>{error}</Notice>}
    </div>
    {file&&impact&&<>
      {impact.routeMismatch&&<div className="fci-bar"><Notice>Product identity or endpoint differs. Check the registration before planning.</Notice></div>}
      <dl className="fci-stats" aria-label={status+" coverage"}>
        {(["tools","work","read","areas"] as const).map(key=>{
          const stat=impact.totals[key];
          return <div key={key} data-metric={key} data-covered={stat.covered}>
            <dt>{{tools:"Tools",work:"Full skills",read:"Reading sets",areas:"Product areas"}[key]}</dt>
            <dd>{stat.covered} <span>/ {stat.total}</span></dd>
            <dd>
            <div className="fci-track"><i style={{width:100*stat.covered/stat.total+"%"}}/></div>
            <small>{stat.gaps} incomplete{stat.unknown?" · "+stat.unknown+" unverified":""}</small></dd>
          </div>;
        })}
      </dl>
      <div className="fci-bar">
        <div className="fci-tabs" role="group" aria-label="Coverage views">
          {screens.map(v=><SurfaceButton key={v} aria-pressed={view===v} onClick={()=>open(v)}>{v}</SurfaceButton>)}
        </div>
        <span>{status} dependencies · {impact.aligned?"Manifest matches":"Manifest differs"}</span>
      </div>
      {view==="Review plan"?<Plan book={book} request={request} update={update} impact={impact} skills={()=>open("Skills")}/>:
       view==="Contracts"?<Details impact={impact}/>:
        <Coverage key={view} impact={impact} area={view==="Areas"} mode={mode} change={mode=>update({...request,mode})} required={required} toggle={toggle} plan={()=>open("Review plan")}/>}
    </>}
  </div>;
}
