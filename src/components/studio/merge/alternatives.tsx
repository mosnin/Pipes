"use client";
import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import {ChevronRight} from "@/components/ui/icon";
import {proposal,selected,titles,verdict,type Criterion,type Group,type Trial} from "@/domain/studio/merge/alternatives";
import type {Study} from "@/domain/studio/merge/search";
import type {Sheet} from "./worker";
import type {Controller} from "./use-merge";
import {toggleList} from "../controls";
import {Pages,short} from "./shared";
import {Costs,label} from "./costs";

type Item={title:string;detail:string;mask:number;key:string;check?:Criterion;reversed?:number[]};
const panes=["Options","Interactions","All trials"] as const;
type Pane=typeof panes[number];
const amount=(n:number,what:string)=>n+" "+what+(n===1?"":"s");
const list=(groups:Group[],m:number)=>selected(groups,m).join(", ");
const statuses={passed:"Passed",failed:"Failed",unknown:"Incomplete",invalid:"Invalid"};
const number=(s:Study)=>s.best===undefined?"No passing result":(s.status==="minimum"?"Minimum cost ":"Best tested cost ")+s.best;

function items(s:Study,pane:Pane):Item[]{
  const {groups}=s.menu;
  if(pane==="Options")return s.options.map(({mask,cost,minimal})=>({
    key:String(mask),mask,title:mask?"Withdraw "+list(groups,mask):"Keep all changes",
    detail:(cost===s.best?(s.status==="minimum"?"Minimum":"Best tested"):(minimal?"Minimal set":"Provisional"))+" · Cost "+cost
  }));
  if(pane==="Interactions")return s.cores.map(({check,keep,minimal,reversed})=>({
    key:check+keep,mask:((1<<groups.length)-1)^keep,check,reversed,title:titles[check],
    detail:(minimal?"Fails with ":"Known failure with ")+(list(groups,keep)||"locked edits alone")
  }));
  return s.trials.map(t=>({
    key:String(t.mask),mask:t.mask,title:t.mask?"Withdraw "+list(groups,t.mask):"Keep all changes",
    detail:statuses[verdict(t)]+" · Cost "+t.cost
  }));
}

function Cells({groups,mask}:{groups:Group[];mask:number}){
  return <span className="rv-bits" aria-hidden="true">
    {groups.map((g,i)=><i key={i} title={"G"+(i+1)+" · "+g.edits.join(", ")} data-out={!!(mask&(1<<i))}/>)}
  </span>;
}
function answers(t:Trial,check:Criterion){
  if(t.unknown.includes(check))return "Incomplete";
  if(!t.failed.includes(check))return "Pass";
  switch(check){
    case "capacity":return amount(t.over!,"overrun");
    case "events":return amount(t.examples!,"example");
    case "signals":return amount(t.samples!,"difference");
    case "targets":return t.misses+(t.misses===1?" miss":" misses");
    default:return "Failed";
  }
}
function Detail({s,study:r,item,controller:c}:{s:Sheet;study:Study;item:Item;controller:Controller}){
  const {mask,reversed,check}=item,{groups,checks}=r.menu;
  const t=r.trials.find(x=>x.mask===mask)!;
  const option=r.options.find(x=>x.mask===mask);
  const {books,picks,scenario}=s.file;
  const field=new Map(s.rows.map(row=>[row.id,label(row.path)]));
  const next=()=>void c.run({books,picks:proposal(groups,mask,picks),scenario});
  return <section className="rv-side" aria-label="Selected combination">
    <div className="rv-row rv-wrap">
      <div className="rv-item"><strong>{check?titles[check]:statuses[verdict(t)]}</strong>
        <small>Withdrawal cost {t.cost}</small></div>
      {option&&!!mask&&<Action disabled={c.busy} primary onClick={next}>Try in review</Action>}
    </div>
    {check&&<p className="st-block">The retained groups below are enough for this failure alongside the locked edits.
      {!!reversed?.length&&<> Restoring any one of these groups clears this check here — {reversed.map(v=>list(groups,v)).join(" or ")}.</>}</p>}
    {!!groups.length&&<div className="rv-keep">
      {groups.map(({edits,cost},i)=><div key={i} className="rv-row" data-group={i+1}>
        <span className="rv-code">G{i+1}</span>
        <div className="rv-item">{edits.map(id=><div key={id}>{field.get(id)} <small>{id}</small></div>)}</div>
        <span>{mask&(1<<i)?"Withdraw · "+cost:"Keep"}</span>
      </div>)}
    </div>}
    {t.invalid?<p className="st-block" data-flag="true">{t.invalid}</p>:<>
      {checks.map(k=><div key={k} className="rv-row" data-criterion={k}>
        <span>{titles[k]}</span>
        <strong data-flag={t.failed.includes(k)||t.unknown.includes(k)||undefined}>{answers(t,k)}</strong>
      </div>)}
      {t.bounded&&<p className="st-block">The search reached its calculation limit. Try fewer groups or select fewer checks.</p>}
    </>}
    {option&&<p className="st-block">{mask?"Try this proposal to restore the selected fields and compare with both original drafts.":"The current decision already passes the selected checks."} Nothing has been saved.</p>}
  </section>;
}

function Results({sheet:s,study:r,controller:c,edit}:{sheet:Sheet;study:Study;controller:Controller;edit:()=>void}){
  const [pane,view]=useState<Pane>(r.options.length?"Options":r.cores.length?"Interactions":"All trials");
  const [choice,pick]=useState("");
  const rows=items(r,pane),item=rows.find(x=>x.key===choice)??rows[0];
  const label=r.status==="impossible"?"No compatible set":r.status==="incomplete"?"Search incomplete":number(r);
  const tied=r.minimums?r.minimums+(r.minimums===1?" match":" matches")+(r.tiedComplete?"":" so far"):null;
  return <>
    <div className="rv-tools">
      <div className="rv-item" role="status"><strong>{label}</strong>
        <small>{r.status==="incomplete"&&<>Lower bound {r.lower} · {number(r)} · </>}
          {tied&&tied+" · "}{amount(r.trials.length,"combination")} · {short(r.reference)}</small>
      </div>
      <Action disabled={c.busy} onClick={edit}>Edit search</Action>
    </div>
    <div className="rv-row rv-wrap rv-breakdown">
      <span>{r.passed} passed</span><span>{r.failed} failed</span><span>{r.invalid} invalid</span>
      <span data-flag={!!r.unresolved||undefined}>{r.unresolved} unresolved</span>
      <span>{r.complete?"Checks complete":amount(r.unknown,"combination")+" with incomplete checks"}</span>
    </div>
    <div className="rv-dual">
      <section>
        {toggleList(panes,pane,p=>{view(p);pick("");},"Alternative results")}
        <div className="rv-row rv-wrap">
          <span>{amount(rows.length,pane==="Options"?"option":pane==="Interactions"?"failure set":"trial")}</span>
          {!!r.menu.groups.length&&<span className="rv-key"><i/> Keep <i data-out="true"/> Withdraw</span>}
        </div>
        {!rows.length&&<p className="st-block">{pane==="Options"?"No passing proposal found. Try unlocking more edits.":"No failing combinations were found for these checks."}</p>}
        <Pages key={pane} rows={rows} count={8} unit="results" show={page=>page.map(x=>
          <SurfaceButton surface="revisionLine" key={x.key} aria-pressed={x.key===item?.key} data-choice={x.key} onClick={()=>pick(x.key)}>
            <span className="rv-item"><strong>{x.title}</strong><small>{x.detail}</small></span>
            <Cells groups={r.menu.groups} mask={x.mask}/><ChevronRight/>
          </SurfaceButton>)}/>
        <p className="st-block">{pane==="Options"?"Each option passes the selected checks against the remaining requests. No smaller subset of its withdrawals is known to pass.":
          pane==="Interactions"?"Each row shows a smallest known set of retained groups for one failure. Other checks can fail independently.":
          "All combinations are ordered by withdrawal cost. Unknown results leave room for additional solutions."}</p>
      </section>
      {item&&<Detail s={s} study={r} item={item} controller={c}/>}
    </div>
  </>;
}

export function Alternatives({sheet:s,controller:c}:{sheet:Sheet;controller:Controller}){
  const [edit,configure]=useState(false);
  return s.study&&!edit?<Results sheet={s} study={s.study} controller={c} edit={()=>configure(true)}/>:
    <Costs sheet={s} controller={c} back={()=>configure(false)}/>;
}
