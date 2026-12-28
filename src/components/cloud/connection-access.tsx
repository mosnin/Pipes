"use client";

import {accessReport,detail,stages} from "@/domain/cloud/providers/access";
import type {Snapshot} from "@/domain/cloud/providers/impact";
import {Action,State} from "./ui";
import {download} from "./pool/chart";

type Props={
  sample:boolean;
  basis:Snapshot;
  change?:(reset:boolean)=>void;
  busy:boolean;
  label:(name:string)=>string;
};
export function Access({basis,sample,change,busy,label}:Props){
  const check=accessReport(basis);
  const held=check.state==="unverified",absent=check.state==="missing";
  const reviewed=basis.tools.filter(t=>t.status==="unavailable");
  function save(){
    download("connection-access",{
      schema:"fabric1.connection-access.v1",basis:sample?"sample":"workspace",at:basis.at,
      version:basis.version,...(basis.project?{project:basis.project,rev:basis.rev}:{}),
      ...check,tools:basis.tools
    });
  }
  return <section className="cn-access" aria-label="Access checks">
    <div className="cn-row">
      <h3>{held?check.label:absent?"Review tool access":"Access checked"}</h3>
      <Action disabled={busy} onClick={save}>Export check</Action>
    </div>
    <ol className="cn-stages">
      {stages(basis).map((item,i)=><li key={item.name}>
        <span aria-hidden>{i+1}</span>
        <div>{item.name}</div>
        <State value={item.result==="Checked"?"passed":item.result==="Hold"?"hold":"pending"} label={item.result}/>
      </li>)}
    </ol>
    {held?<p className="cn-hint" role="status">{sample?"The sample installation is inactive. Reactivate it before checking tool grants.":check.action}</p>:
      <div className="cn-tool-detail">
        {reviewed.map(t=><div key={t.name}><strong>{label(t.name)}</strong><p>{detail(t.reason??"unavailable")}</p></div>)}
        {!absent&&<p className="cn-hint">{check.required===1?"The required tool is":"All "+check.required+" required tools are"} available at this check. Worker permission and human approval are separate.</p>}
      </div>}
    <p className="cn-hint">{sample?"The sample models both an organization installation and individual tool grants. No live services are contacted.":"Accounts checks the installation before Fabric1 reads the catalog. A new claim, guarded start or lease renewal requires a fresh check."}</p>
    {sample&&change&&<div className="cn-drill">
      <div><h3>Installation drill</h3>
        <small>{held?"Existing sample grants will be checked again.":"Pause access across this sample workspace. Individual tool selections will be preserved."}</small></div>
      <Action primary={held} disabled={busy} onClick={()=>change(held)}>{held?"Restore installation":"Pause installation"}</Action>
    </div>}
  </section>;
}
