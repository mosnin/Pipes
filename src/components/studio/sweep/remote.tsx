"use client";
import {useState} from "react";
import useSWR from "swr";
import {Action,canEdit} from "@/components/cloud/ui";
import {CloudLink} from "@/components/cloud/data";
import {useShell} from "@/components/shell/preferences";
import {fetcher} from "@/lib/swr";
import {callApi} from "@/components/runs/run-format";
import type {Plan} from "@/domain/studio/sweep/plan";
import type {Result} from "@/domain/studio/sweep/reduce";
import type {Command,Header,Status} from "@/domain/studio/sweep/types";
import {message,useStudio} from "../context";
import {Board} from "./board";
import {Verdict} from "./sample";
import type {StudyRecord} from "@/domain/studio/release";

export const endpoint="/api/studio/sweep";
export async function send<T>(body:{release:string;command:Command}|{task:{id:string;part:number}}){
  const response=await callApi<T>(endpoint,{method:"POST",body});
  if(!response.ok)throw Error(response.message);
  return response.data;
}
export function Active({id,back}:{id:string;back:()=>void}){
  const {workspaceId,role}=useShell();
  const {remember,change,saved,dirty}=useStudio();
  const editable=canEdit(role);
  const [issue,warn]=useState("");
  const [pending,wait]=useState("");
  const base=endpoint+"?id="+encodeURIComponent(id);
  const opts={shouldRetryOnError:false,revalidateOnFocus:false};
  const {data:plan,error:first}=useSWR([base,"screening",workspaceId],()=>fetcher<Plan>(base+"&view=screening"),opts);
  const {data:s,error,mutate}=useSWR([base,workspaceId],()=>fetcher<Status>(base),{
    ...opts,refreshInterval:v=>!v||v?.state==="finished"?0:v?.state==="running"?4000:15000
  });
  const {data:result,error:failed}=useSWR(s?.decision?[base,"decision",workspaceId]:null,()=>fetcher<Result>(base+"&view=result"),opts);
  if(first||error||failed||!s||!plan||plan.quote.release!==saved||dirty)return <div className="st-block st-list">
    {first||error||failed?<p role="alert">{message(first||error||failed)}</p>:s&&plan?<p>Open the pinned version to inspect this search.</p>:
      <p role="status">Opening design search…</p>}
    <Action onClick={back}>Search setup</Action></div>;
  const {rev,state,quote,decision,checking,final,ready,busy,held,done,attempts}=s;
  const release=quote.release;
  const disabled=!!pending||!editable;
  async function act(name:string,fn:()=>Promise<unknown>){
    warn("");wait(name);
    try{await fn();await mutate();}
    catch(e){warn(message(e));void mutate().catch(()=>{});}
    finally{wait("");}
  }
  const issueCommand=(command:Command)=>void act(command.op,()=>send<Header>({release,command}));
  const run=(part:number)=>void act("screen",()=>send({task:{id,part}}));
  const open=()=>void act("study",async()=>{
    const record=await fetcher<StudyRecord>("/api/studio?study="+encodeURIComponent(final!.study));
    if(record.release!==release)throw Error("The source changed.");
    remember(record.study,record);change("Architecture");
  });
  return <Board plan={plan} result={result} ready={ready} active={busy} done={done} attempts={attempts}
    title={"Workspace search · "+state} issue={issue}
    description={editable?"People and agents share the same group receipts. Updates appear here automatically.":"Read-only workspace evidence."}
    run={disabled||state!=="running"?undefined:run}
    toolbar={<>
      <Action disabled={!!pending} onClick={back}>Search setup</Action>
      {editable&&state==="running"&&done.length<quote.parts&&<>
        <Action disabled={disabled} onClick={()=>issueCommand({op:"pause",id,rev})}>Pause</Action>
        <Action disabled={disabled||!ready.length} primary onClick={()=>run(ready[0])}>{pending==="screen"?"Screening…":"Run next group"}</Action>
      </>}
      {editable&&state==="running"&&done.length===quote.parts&&<Action disabled={disabled} primary onClick={()=>issueCommand({op:"freeze",id,rev})}>Freeze shortlist</Action>}
      {editable&&state==="paused"&&<Action disabled={disabled} primary onClick={()=>issueCommand({op:"resume",id,rev})}>Resume</Action>}
      {editable&&decision&&(state==="frozen"||state==="checking")&&<Action disabled={disabled||!result||
        !!checking&&checking.expires>(s.observed??0)} primary onClick={()=>issueCommand({op:"confirm",id,rev,decision:decision.id})}>
        {pending?"Checking…":checking?"Resume check":decision.passing&&quote.reserved?"Verify shortlist":"Record comparison"}</Action>}
    </>}
    verdict={final&&<Verdict final={final} open={open}/>}
    settings={<>
      <div className="st-block st-list">
        <h3>Agent handoff</h3>
        <p>{ready.length} ready · {busy.length} in progress · {held.length} held</p>
        {state==="running"&&!!held.length&&<p role="alert">Review expired attempts. Pause and resume to reopen held groups.</p>}
        <small>Search ID</small><code>{id}</code>
        {ready.length>0&&<><small>Next screen_sweep request</small><code>{JSON.stringify({id,part:ready[0]})}</code>
          <small>Group indices start at zero in the API.</small></>}
        {decision&&<><small>Decision</small><code>{decision.id}</code></>}
        <CloudLink href={"/studio?sweep="+id}>Permalink</CloudLink>
        <Action onClick={()=>void mutate()} disabled={!!pending}>Refresh</Action>
      </div>
    </>}/>;
}
