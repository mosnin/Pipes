"use client";

import {useMemo,useState} from "react";
import useSWR from "swr";
import {useShell} from "@/components/shell/preferences";
import {SurfaceButton} from "@/components/ui/button";
import {Select} from "@/components/ui/select";
import {ArrowRight,Checkmark,Dismiss} from "@/components/ui/icon";
import {chain,impactOf,type Impact,type Route,type Snapshot,type Source} from "@/domain/cloud/providers/impact";
import {connectionCase} from "@/domain/cloud/providers/fixture";
import {useCloud} from "./data";
import {Action,Loading,Modes,Notice,State} from "./ui";
import {download,fmt} from "./pool/chart";
import {Access} from "./connection-access";
import {accessReport} from "@/domain/cloud/providers/access";
import "./connections.css";

type Props=Source&{pick:(task:string)=>void;selected?:string};
type Tab="coverage"|"impact"|"outages"|"access";
const display=new Map([
  ["github","GitHub"],["gitlab","GitLab"],["gmail","Gmail"],["googledrive","Google Drive"],["googlecalendar","Google Calendar"],
  ["googledocs","Google Docs"],["googlesheets","Google Sheets"],["slack","Slack"],
  ["linear","Linear"],["hubspot","HubSpot"],["salesforce","Salesforce"],["jira","Jira"],["notion","Notion"]
]);
const label=(s:string)=>display.get(s)??s;
const list=(tools:string[])=>tools.map(label).join(", ");
const title=(p:Route)=>p.decisions.map(d=>d.route).join(" → ")||"Default";
const stamp=(n:number)=>new Date(n).toLocaleTimeString("en-GB",{hour12:false});

export function Connections(props:Props){
  const {guest,read,actor}=useCloud();
  const {workspaceId}=useShell();
  const {project,version}=props;
  const [mode,view]=useState<Tab>("coverage");
  const scope=project?"project="+encodeURIComponent(project.id):"version="+encodeURIComponent(version);
  const url="/api/cloud?connections&"+scope;
  const key=JSON.stringify(["connection-review",workspaceId,actor,scope,project?.rev]);
  const req=useSWR<Snapshot>(key,async()=>{
    const v=await read(url) as Snapshot;
    if(v.version!==version||v.rev!==project?.rev||v.project!==project?.id)throw new Error("The project changed. Refresh the workspace.");
    return v;
  },{dedupingInterval:guest?2000:0,revalidateOnMount:true,revalidateOnFocus:!guest,shouldRetryOnError:false,keepPreviousData:false});
  if(!req.data||req.error)return <Loading error={req.error} retry={()=>void req.mutate().catch(()=>undefined)}/>;
  return <Review {...props} {...{mode,view}} basis={req.data} busy={req.isValidating} refresh={async()=>{await req.mutate();}}
    key={key+JSON.stringify(req.data.tools)}/>;
}

function Review({basis,busy,refresh,mode,view,...props}:Props&{basis:Snapshot;busy:boolean;refresh:()=>Promise<void>;mode:Tab;view:(tab:Tab)=>void}){
  const {guest,setExampleTools,setExampleInstallation}=useCloud();
  const [path,open]=useState<number>();
  const [changes,stage]=useState<string[]>([]);
  const [message,say]=useState("");
  const [error,fail]=useState("");
  const [waiting,saving]=useState(false);
  const {version,project,plan,hierarchy}=props;
  const r=useMemo(()=>{
    const lose=changes.filter(name=>basis.tools.some(t=>t.name===name&&t.status==="available"));
    const restore=changes.filter(name=>!lose.includes(name));
    return impactOf({version,project,plan,hierarchy},basis,{lose,restore});
  },[version,project,plan,hierarchy,basis,changes]);
  const p=r.routes.find(q=>q.id===path)??r.routes.find(q=>q.missing.length)??r.routes[0];
  const toggle=(tools:string[])=>{
    say("");fail("");
    stage([...changes.filter(x=>!tools.includes(x)),...tools.filter(x=>!changes.includes(x))]);
  };
  const clear=()=>{stage([]);say("");fail("");};
  const applying=busy||waiting;
  async function update(apply:boolean){
    saving(true);fail("");say("");
    try{
      if(apply&&guest&&setExampleTools)await setExampleTools(r.tools.map(({name,available})=>({name,available})));
      await refresh();
      if(apply)stage([]);
      say(apply?"Updated this sample workspace.":"Connection check complete.");
    }catch(e){fail(e instanceof Error?e.message:"Could not recheck these connections.");}
    finally{saving(false);}
  }
  async function installation(activate:boolean){
    if(!guest||!setExampleInstallation)return;
    saving(true);clear();
    try{await setExampleInstallation(activate);await refresh();}
    catch{fail("Could not refresh the sample. Check access again.");}
    finally{saving(false);}
  }
  const hasTools=!!r.tools.length;
  const uncertain=basis.tools.some(t=>t.status!=="available"&&t.status!=="unavailable");
  const access=accessReport(basis);
  const showRepairs=mode!=="access"&&!uncertain&&r.repairs.length>0&&(mode!=="coverage"||r.restoreAll.length!==1);
  const closed=!!project&&project.state!=="running";
  if(applying&&!guest)return <section className="cn-review" aria-label="Workspace connections" aria-busy>
    <p className="cn-hint" role="status">Checking workspace access…</p>
  </section>;
  return <section className="cn-review" aria-label="Workspace connections">
    <div className="cn-heading">
      <div><h3>{r.hypothetical?"Connection scenario":guest?"Sample connections":"Workspace connections"}</h3>
        <small>{guest?"Sample workspace":"Admetos"} · Checked {stamp(r.at)}</small></div>
      <div className="cloud-actions">
        {r.hypothetical&&<Action disabled={applying} onClick={clear}>Reset</Action>}
        {r.hypothetical&&guest&&!uncertain&&setExampleTools&&<Action primary disabled={applying} onClick={()=>void update(true)}>Apply to sample</Action>}
        <Action disabled={applying} onClick={()=>void update(false)}>{applying?"Checking…":"Check again"}</Action>
      </div>
    </div>
    {error&&<Notice>{error}</Notice>}
    {message&&<Notice role="status">{message}</Notice>}
    {closed&&<p className="cn-hint">Project {project.state}. These connections describe dependencies only. Dispatch is closed.</p>}
    {uncertain&&<div className="cn-warning cn-row"><span>{guest?"Sample installation paused":access.label}. Unverified tasks stay on hold.</span>
      {mode!=="access"&&<Action onClick={()=>{clear();view("access");}}>Review access</Action>}</div>}
    {!hasTools?<p className="cn-hint">No remaining task on these routes requires a workspace connection.</p>:<>
      <dl className="cn-summary" aria-live="polite">
        <div><dt>Open routes</dt><dd>{r.open} / {r.total}</dd></div>
        <div><dt>Available tools</dt><dd>{r.tools.length-r.restoreAll.length} / {r.tools.length}</dd></div>
        <div><dt>Smallest outage</dt><dd>{!r.open?"Held":r.loss.status==="limited"?"Unknown":r.loss.cut===null?"None":r.loss.cut.length+(r.loss.cut.length===1?" tool":" tools")}</dd></div>
      </dl>
      <div className="cn-toolbar">
        <Modes label="Connection analysis" choices={[["coverage","Routes"],["impact","Impact"],["outages","Outages"],["access","Access"]]} value={mode} onSelect={(tab:Tab)=>{if(tab==="access")clear();view(tab);}}/>
        <Action disabled={applying} onClick={()=>download("connection-study",{schema:"fabric1.connection-study.v1",basis:guest?"sample":"workspace",external_action_authorized:false,...r})}>Export study</Action>
      </div>
      {r.hypothetical&&<p className="cn-warning">Simulation only. {r.lose.length?"Removed "+list(r.lose)+". ":""}{r.restore.length?"Restored "+list(r.restore)+".":""}</p>}
      {mode==="access"?<Access sample={guest} basis={basis} busy={applying} label={label} change={setExampleInstallation?installation:undefined}/>:mode==="coverage"?<>
        {!uncertain&&<Tools {...{r,toggle,changes}}/>}
        <Matrix r={r} inspect={id=>{open(id);view("impact");}}/>
      </>:mode==="impact"?<ImpactTable {...props} {...{r,p,open}}/>:<Outages r={r} remove={tools=>{toggle(tools);open(undefined);view("coverage");}}/>}
      {showRepairs&&<div className="cn-repair">
        <div className="cn-row"><h3>Repair options</h3>
          {r.repairs.length>1&&<Action onClick={()=>toggle(r.restoreAll)}>Test all repairs</Action>}</div>
        {r.repairs.map(({group,opens})=><div className="cn-row" key={group.join()}>
          <div>{list(group)}<small>Reopens {opens.length===1?"route ":"routes "}{opens.join(", ")}</small></div>
          <Action aria-label={"Test repair for "+list(group)} onClick={()=>toggle(group)}>Test repair</Action>
        </div>)}
        {r.repairs.length===1&&r.repairs[0].group.length<r.restoreAll.length&&
          <Action onClick={()=>toggle(r.restoreAll)}>Test all repairs</Action>}
      </div>}
      <p className="cn-hint">Open routes have all required connections at this check. Decisions, human approvals and leases still apply.
        {guest?" No real tools run in the sample.":" Agents must recheck when they claim, begin or renew guarded work."}</p>
    </>}
  </section>;
}

function Tools({r,toggle,changes}:{r:Impact;toggle:(tools:string[])=>void;changes:string[]}){
  return <div className="cn-tools" role="group" aria-label="Simulate connection changes">
    {r.tools.map(t=><div className="cn-tool" key={t.name} data-change={changes.includes(t.name)}>
      <div><strong title={t.name}>{label(t.name)}</strong>
        <small>{t.tasks.length} {t.tasks.length===1?"task":"tasks"} · {t.paths.length} {t.paths.length===1?"route":"routes"}</small></div>
      <div><State value={t.available?"passed":"hold"} label={changes.includes(t.name)?t.available?"Restored":"Removed":t.status==="available"?"Available":t.status.replace(/^./,c=>c.toUpperCase())}/>
        <small>{t.available?(t.lost?t.lost+(t.lost===1?" route at risk":" routes at risk"):"No further loss"):(t.recovered?"Reopen "+t.recovered+" if restored":"Needs other repairs")}</small></div>
      <Action aria-label={(changes.includes(t.name)?"Undo change to ":t.available?"Test loss of ":"Test repair of ")+label(t.name)}
        onClick={()=>toggle([t.name])}>{changes.includes(t.name)?"Undo":t.available?"Test loss":"Test repair"}</Action>
    </div>)}
  </div>;
}

function Matrix({r,inspect}:{r:Impact;inspect:(id:number)=>void}){
  return <div className="cn-matrix">
    <h3>Route dependencies</h3>
    <div className="cn-scroll" tabIndex={0} role="region" aria-label="Route dependencies">
      <table><thead><tr><th>Route</th>{r.tools.map(t=><th key={t.name}>{label(t.name)}</th>)}<th>Impact</th></tr></thead>
      <tbody>{r.routes.map(p=><tr key={p.id}>
        <th><SurfaceButton type="button" surface="link" onClick={()=>inspect(p.id)} aria-label={"Inspect route "+p.id+" "+title(p)}>
          <small>{p.id} / </small> {title(p)}
        </SurfaceButton></th>
        {r.tools.map(t=><td key={t.name}>
          {p.tools.includes(t.name)?<span className="cn-mark" data-ok={t.available}>
            {t.available?<Checkmark animate="none"/>:<Dismiss animate="none"/>}
            <span className="sr-only">{t.available?"Available":"Unavailable"}</span></span>:<span className="cn-empty">–</span>}
        </td>)}
        <td><SurfaceButton type="button" surface="link" onClick={()=>inspect(p.id)} aria-label={"View impact for "+title(p)}>
          <State value={p.missing.length?"hold":"active"} label={p.missing.length?(p.direct+p.waiting)+" held":"Open"}/>
          <ArrowRight/>
        </SurfaceButton></td>
      </tr>)}</tbody></table>
    </div>
  </div>;
}

function ImpactTable({plan,r,p,open,pick,selected}:Props&{r:Impact;p:Route;open:(id:number)=>void}){
  const names=new Map(plan.tasks.map(t=>[t.id,t.title]));
  return <div className="cn-impact">
    <div className="cn-row">
      <Select size="sm" aria-label="Inspect route" options={r.routes.map(t=>({value:String(t.id),label:t.id+" / "+title(t)}))}
        value={String(p.id)} onValueChange={s=>open(Number(s))}/>
      {p.steps.length>0&&<Action onClick={()=>download("systems-pro-route-"+p.id,connectionCase(plan,r,p.id))}>Export for Systems Pro</Action>}
    </div>
    <p className="cn-hint">{p.direct} direct {p.direct===1?"hold":"holds"} · {p.waiting} downstream · {p.steps.length-p.direct-p.waiting} unaffected</p>
    {p.steps.map(t=><div className="cn-step" key={t.id} data-current={selected===t.id}>
      <div>{t.path&&<small>{t.path}</small>}
        <SurfaceButton type="button" surface="link" onClick={()=>pick(t.id)}>{names.get(t.id)}</SurfaceButton>
        {t.toolkit&&<small>{label(t.toolkit)}</small>}</div>
      <div>{t.direct?<State value="hold" label={"Needs "+label(t.toolkit!)}/>:t.from?
        <details><summary>Waiting on {names.get(t.from)}</summary>
          <ol>{chain(p,t.id).map(id=><li key={id}><SurfaceButton type="button" surface="link" onClick={()=>pick(id)}>{names.get(id)}</SurfaceButton></li>)}</ol>
        </details>:<State value="active" label="Unaffected"/>}</div>
    </div>)}
    <p className="cn-hint">Expand a waiting task for a shortest chain. The export uses synthetic IDs to check dependencies without sharing work content.</p>
  </div>;
}

function Outages({r,remove}:{r:Impact;remove:(tools:string[])=>void}){
  const loss=r.loss;
  const [n,focus]=useState(1);
  if(loss.status==="limited")return <p className="cn-hint">This system exceeded the exact counting limit. Select a specific outage in Routes. No minimum was established.</p>;
  if(loss.status==="blocked")return <p className="cn-hint">All routes are held. Check access before testing further losses.</p>;
  const selected=loss.rows[n]??loss.rows[0];
  return <div className="cn-loss">
    {loss.cut?<div className="cn-row">
      <div><h3>Smallest outage that closes all routes</h3><p>{list(loss.cut)}</p></div>
      <Action onClick={()=>remove(loss.cut!)}>Test outage</Action>
    </div>:<p className="cn-hint">At least one route can finish without any further connections.</p>}
    <p className="cn-hint">{fmt(loss.domain)} combinations of {loss.tools.length} tools used by {r.open} currently open {r.open===1?"route":"routes"}.
      {" "}Each tool can fail once across all copies. No outage probabilities are assumed.</p>
    <div className="cn-scroll" role="region" tabIndex={0} aria-label="Outage counts">
      <table><thead><tr><th>Tools lost</th><th>All open</th><th>Some open</th><th>None open</th><th>Worst left</th></tr></thead>
        <tbody>{loss.rows.map(c=><tr key={c.lost} data-current={c.lost===selected.lost}>
          <th><SurfaceButton type="button" surface="link" aria-label={"Explore loss of "+c.lost} aria-pressed={c.lost===selected.lost} onClick={()=>focus(c.lost)}>{c.lost}</SurfaceButton></th>
          <td>{fmt(c.all)}</td><td>{fmt(c.partial)}</td><td>{fmt(c.none)}</td><td>{c.min} / {r.open}</td>
        </tr>)}</tbody></table>
    </div>
    <div className="cn-distribution">
      <h3>{selected.lost} {selected.lost===1?"tool":"tools"} lost · {fmt(selected.cases)} {selected.cases==="1"?"combination":"combinations"}</h3>
      {selected.counts.map(c=><div className="cn-bar" key={c.survive}>
        <span>{c.survive} open</span>
        <span aria-hidden><i style={{width:(100*Number(c.count)/Number(selected.cases))+"%"}}/></span><span>{fmt(c.count)}</span>
      </div>)}
    </div>
  </div>;
}
