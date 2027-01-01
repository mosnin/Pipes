"use client";

import { useMemo, useState } from "react";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { feedbackPorts, readRefinement, refineSystems, type Feedback, type Refinement } from "@/domain/cloud/feedback";
import type { Overview } from "@/domain/cloud/overview";
import { policySchema } from "@/domain/cloud/plan";
import type { Version } from "@/domain/cloud/records";
import { checkedJson } from "@/domain/cloud/rule";
import { useAction, useCloud, useRecord } from "./data";
import { Limits } from "./composer";
import { FeedbackView } from "./feedback-view";
import { FieldRule } from "./field-rule";
import { Action, CloudLink, CloudTitle, InputGroup, Jump, Modes, Notice, Quiet, short } from "./ui";
import "./feedback.css";

type Team=Feedback["build"];
const blank = (version=""):Team => ({version,input:"",output:""});
const message=(error:unknown)=>error instanceof Error?error.message:"Check the selected teams.";
function fill(team:Team,v?:Version) {
  if (!v || team.version!==v.id) return team;
  const ports=feedbackPorts(v.plan);
  const output=team.output || ports.answers[0] || "";
  return {...team,output,input:team.input || ports.receivers[output]?.[0] || ""};
}
function Boundary({name,library,team,change,v}:{name:"Author"|"Reviewer";library:Overview["versions"];
  team:Team;change:(team:Team)=>void;v?:Version}) {
  const list=library.filter(t=>t.state==="published").map(t=>({value:t.id,label:t.name+" / "+short(t.id)}));
  if (v && !list.some(s=>s.value===v.id)) list.push({value:v.id,label:v.plan.name+" / "+short(v.id)});
  const ports=v && feedbackPorts(v.plan);
  function options(ids:string[]) {
    return ids.map(id=>({value:id,label:(v?.plan.tasks.find(t=>t.id===id)?.title??id)+" / "+id}));
  }
  return <div className="iteration-entry cloud-form">
    <div className="iteration-title"><h2>{name}</h2>{v && <CloudLink className="ref" href={"/systems?version="+v.id}>Inspect release</CloudLink>}</div>
    <InputGroup label="Published system">
      <Select size="sm" aria-label={name+" system"} value={team.version} onValueChange={version=>change(blank(version))}
        placeholder="Choose a team" options={list}/>
    </InputGroup>
    {ports && (ports.issue?<Notice>{ports.issue}</Notice>:<div className="cloud-duo">
      <InputGroup label="Receive at">
        <Select size="sm" aria-label={name+" entry"} value={team.input} onValueChange={input=>change({...team,input})}
          options={options(ports.receivers[team.output]??[])}/>
      </InputGroup>
      <InputGroup label={name==="Author"?"Answer from":"Review from"}>
        <Select size="sm" aria-label={name+" exit"} value={team.output}
          onValueChange={output=>change({...team,output,input:""})} options={options(ports.answers)}/>
      </InputGroup>
    </div>)}
    <small>{name==="Author"?"The selected entry receives the previous answer and its critique on revision.":"Only the selected entry receives the answer. Choose an output that returns the review field."}
      {" "}Other entries wait. Every team can read the project input.</small>
  </div>;
}

function initial(from?:Version):Refinement {
  const f=from?.hierarchy?.feedback;
  return f&&from?{name:from.plan.name,goal:from.plan.goal,feedback:f,policy:from.plan.policy}:
    {name:"",goal:"",feedback:{build:blank(from?.state==="published"?from.id:""),review:blank(),
      accept:{field:"score",op:"gte",value:85},rounds:3,separate:true},policy:policySchema.parse({attempts:1})};
}
export function FeedbackBuilder({from,data}:{from?:Version;data:Overview}) {
  const {guest,go}=useCloud();
  const {submit,error,busy,clear}=useAction();
  const [raw,set]=useState<Refinement>(()=>initial(from));
  const [signal,setSignal]=useState<string>();
  const [json,setJson]=useState("");
  const [issue,setIssue]=useState("");
  const [tab,setTab]=useState<"build"|"preview"|"json">("build");
  const a=useRecord("version",raw.feedback.build.version);
  const b=useRecord("version",raw.feedback.review.version);
  const spec=useMemo(()=>({...raw,feedback:{...raw.feedback,
    build:fill(raw.feedback.build,a.data),review:fill(raw.feedback.review,b.data)}}),[raw,a.data,b.data]);
  const preview=useMemo(()=>{
    if (!a.data || !b.data) return {error:"Choose two published teams."};
    if (!spec.name.trim() || !spec.goal.trim()) return {error:"Enter a name and objective."};
    try {return {built:refineSystems(spec,[a.data,b.data])};}
    catch(err) {return {error:message(err)};}
  },[spec,a.data,b.data]);
  function patch(change:Partial<Refinement>) {clear();set({...raw,...change});}
  function feedback(change:Partial<Refinement["feedback"]>) { patch({feedback:{...raw.feedback,...change}}); }
  function apply() {
    try {
      const definition=readRefinement(checkedJson(json));
      clear();set(definition);setTab("build");setIssue("");setSignal(undefined);
    } catch(e) {setIssue(message(e));}
  }
  const policy={...policySchema.parse({attempts:1}),...raw.policy};
  async function save() {
    if (!preview.built || tab==="json") return;
    const v=await submit("feedback",{spec,...(from?.hierarchy?.feedback?{parent:from.id}:{})});
    if(v) go("/systems?version="+v.id);
  }
  return <>
    <CloudTitle title={from?.hierarchy?.feedback?"Revise feedback":"New feedback system"}
      subline="Return a critique to the author until one answer qualifies. A failed final review stops the project.">
      <Jump href={from?"/systems?version="+from.id:"/systems?library=1"}>Back</Jump>
      <Action primary onClick={save} disabled={!preview.built||!!busy||tab==="json"}>{busy?"Saving…":"Save draft"}</Action>
    </CloudTitle>
    <div className="cloud-bar"><Modes label="Feedback design" value={tab}
      choices={[[ "build","Teams" ],["preview","Preview"],["json","JSON"]]} onSelect={next=>{
        if(next==="json"&&next!==tab)setJson(JSON.stringify(spec,null,2));
        setIssue("");setTab(next);
      }}/>
      {guest && <Jump href="/systems?network=dispatch">Delivery example</Jump>}
    </div>
    <div className="cloud-split">
      <div>
        {tab==="json"?<div className="cloud-form cloud-pad">
          <InputGroup label="Feedback definition" description="This file references published versions in this workspace. Review the selected ports before saving.">
            <Textarea density="compact" rows={23} maxLength={20000} spellCheck={false} value={json} onChange={e=>setJson(e.target.value)}/>
          </InputGroup>
          <Notice>{issue}</Notice>
          <div className="cloud-actions"><Action onClick={apply}>Apply definition</Action></div></div>:
        tab==="preview"?preview.built?<FeedbackView {...preview.built}/>:<Quiet>{preview.error}</Quiet>:<>
          {!data.versions.some(v=>v.state==="published") && <div className="cloud-pad">
            <p>Publish read-only teams before connecting them. Each team needs an agent entry with a path to its answer.</p>
            <Jump href="/systems?new=1">Create a team</Jump>
          </div>}
          <Boundary name="Author" library={data.versions} team={spec.feedback.build} v={a.data} change={build=>feedback({build})}/>
          <Boundary name="Reviewer" library={data.versions} team={spec.feedback.review} v={b.data} change={review=>feedback({review})}/>
          <div className="iteration-entry cloud-form"><h2>Acceptance rule</h2>
            <FieldRule rule={spec.feedback.accept} update={accept=>feedback({accept})} input={signal} setInput={setSignal}/>
          </div>
        </>}
      </div>
      <aside className="cloud-panel">
        <fieldset className="cloud-form" disabled={tab==="json"||!!busy}>
          <InputGroup label="System name"><Input density="compact" value={spec.name} maxLength={100} onChange={e=>patch({name:e.target.value})}/></InputGroup>
          <InputGroup label="Objective"><Textarea density="compact" value={spec.goal} rows={3} maxLength={1200} onChange={e=>patch({goal:e.target.value})}/></InputGroup>
          <InputGroup label="Round limit">
            <Input density="compact" min={1} max={8} step={1} type="number"
              value={Number.isFinite(spec.feedback.rounds)?spec.feedback.rounds:""} onChange={e=>feedback({rounds:e.target.valueAsNumber})}/>
          </InputGroup>
          <InputGroup label="Credentials" description="Separation prevents the same identity serving both roles. It cannot prove that operators are independent.">
            <Select size="sm" aria-label="Credentials" value={spec.feedback.separate===false?"shared":"separate"}
              options={[{value:"separate",label:"Require separate identities"},{value:"shared",label:"Allow the same identity"}]}
              onValueChange={v=>feedback({separate:v==="separate"})}/>
          </InputGroup>
          <Limits policy={policy} change={patches=>patch({policy:{...policy,...patches}})}/>
        </fieldset>
        {preview.built?<p>{preview.built.plan.tasks.length} tasks · {preview.built.hierarchy.frames.length} instances</p>:
          <small role="status">{preview.error}</small>}
        <Notice>{a.error?.message??b.error?.message??error}</Notice>
        {tab!=="json" && <Action onClick={save} disabled={!preview.built||!!busy}>Save feedback system</Action>}
      </aside>
    </div>
  </>;
}
