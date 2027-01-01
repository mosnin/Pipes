"use client";
import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {useCloud} from "@/components/cloud/data";
import {Input} from "@/components/ui/input";
import {saveFile} from "../controls";
import {message,useStudio} from "../context";
import {short} from "./shared";
import type {Controller,Library} from "./use-merge";
import type {Sheet} from "./worker";

export function Decision({sheet,library,controller:c}:{sheet:Sheet;library:Library;controller:Controller}){
  const {load}=useStudio(),{guest}=useCloud();
  const [saved,set]=useState<{id:string;historyMatched?:boolean}>();
  const {outcome:r,candidate}=sheet;
  if(!r||!candidate)return <p className="st-block">Resolve every conflict and check the combined model first.</p>;
  const checked=!r.flags.length||c.confirmed===r.expected;
  const known=Object.values(sheet.sources).every(id=>library.entries.some(v=>v.id===id));
  const canSave=library.editable&&(guest||known);
  async function save(){
    try{
      c.warn("");
      const version=await library.combine(sheet,checked);
      set(version);
    }catch(e){c.warn(message(e));}
  }
  return <div className="rv-dual">
    <section className="st-block st-list">
      <h3>Review before saving</h3>
      {r.flags.length?<ul className="rv-issues">{r.flags.map(s=><li key={s}>{s}</li>)}</ul>:
        <p>No differences outside the selected changes were found in the checks shown.</p>}
      <p>Saving creates a draft. Run the relevant experiments and safety checks before operational use. This review does not approve a release or start any external action.</p>
      {!!r.flags.length&&<label className="rv-ack">
        <Input type="checkbox" density="compact" checked={checked} disabled={library.busy||!!saved} aria-label="Acknowledge review findings"
          onChange={e=>c.approve(e.target.checked?r.expected:"")}/>
        I have reviewed these findings and want to keep a draft.
      </label>}
      {guest?<p>The base, both drafts and the combined version stay in this sample tab. Existing versions keep their history.</p>:
        <p>{!known?"To record both parents, choose three saved library versions. You can still open the combined draft.":
          "The workspace checks access, ancestry and the evidence again before saving."}</p>}
      {saved?<div className="st-list">
        <strong role="status">{saved.historyMatched?"Saved merge":"Existing version retained"} · {short(saved.id)}</strong>
        {saved.historyMatched===false&&<p>The same content was already saved with different history.</p>}
        <Action primary onClick={()=>load(candidate,saved.id)}>Open saved version</Action>
      </div>:<div className="st-actions">
        <Action primary disabled={!canSave||!checked||library.busy||c.busy} onClick={()=>void save()}>
          {library.busy?"Saving…":guest?"Save in tab":"Save merge"}</Action>
        <Action disabled={!checked||library.busy||c.busy} onClick={()=>load(candidate)}>Open draft</Action>
        <Action disabled={!checked||library.busy||c.busy} onClick={()=>saveFile("fabric1-combined.json",JSON.stringify(candidate))}>Download system</Action>
      </div>}
    </section>
    <section className="rv-side st-block st-list">
      <h3>Evidence</h3>
      <p>Review files contain the three source systems and selected choices. Keep them inside the authorized workspace. Opening a review recalculates the result. The check identifies changes to the evidence and cannot authenticate the author.</p>
      <dl className="rv-ids">
        {Object.entries({...sheet.sources,combined:r.target,review:r.expected}).map(([label,id])=>
          <div key={label}><dt>{label}</dt><dd><code>{id}</code></dd></div>)}
      </dl>
    </section>
  </div>;
}
