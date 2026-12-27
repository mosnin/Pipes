"use client";

import {useEffect,useRef,useState} from "react";
import {turnInstructions} from "@/domain/cloud/turn-plan";
import type {Dispatch} from "@/domain/studio/schedules/dispatch";
import type {Study} from "@/domain/studio/study";
import {useShell} from "@/components/shell/preferences";
import {useCloud,useAction} from "@/components/cloud/data";
import {Action,canEdit} from "@/components/cloud/ui";
import {message,useStudio} from "./context";
import {useArchive} from "./use-archive";

export function TurnHandoff({d,data}:{d:Dispatch;data:Study}){
  const {a,dirty,save,saved,record}=useStudio();
  const {go,guest}=useCloud();
  const {role}=useShell();
  const {submit,busy,error}=useAction();
  const {archive,saving}=useArchive();
  const [issue,show]=useState("");
  const current=useRef(false);
  useEffect(()=>{current.current=true;return ()=>{current.current=false;};},[]);
  if(!guest&&!canEdit(role))return null;
  const source=!!saved&&!dirty;
  const ready=source && record?.release===saved && record.study===data;
  async function draft(){
    if(!ready||!saved||!record||busy)return;
    try{
      show("");
      const request=await turnInstructions(record,{id:saved,book:a.book},d);
      if(!current.current)return;
      const version=await submit("turns",{request});
      if(version&&current.current)go("/systems?version="+version.id);
    }catch(e){show(message(e));}
  }
  return <section className="st-block st-list" aria-label="Dispatch project">
    <div className="st-strip"><h3>Run with a team</h3><small>{d.game.slots} turns · 1 review</small></div>
    <p>Intake records requests. A separate dispatcher can choose {d.control.length?"on "+(d.control.length===1?"turn ":"turns ")+d.control.join(", "):"no turns"}. A person checks the evidence before release.</p>
    <div className="st-actions">
      {!source?<Action key="save" primary onClick={()=>save("")}>Save source</Action>:
        !ready?<Action key="record" primary onClick={archive} disabled={saving}>{saving?"Recording…":"Record experiment"}</Action>:
          <Action key="draft" primary onClick={draft} disabled={!!busy}>{busy?"Rechecking…":"Draft turn system"}</Action>}
      <small>{guest?"Sample only · stays in this tab":"No work starts until you publish and launch."}</small>
    </div>
    {(error||issue)&&<p role="alert">{error||issue}</p>}
  </section>;
}
