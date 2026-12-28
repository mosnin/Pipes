"use client";

import { useEffect, useMemo, useState } from "react";
import { SurfaceButton } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Action } from "@/components/cloud/ui";
import { ArrowLeft, ArrowRight, ArrowCounterclockwise, ChevronRight, Download, PlayCircle, Lock } from "@/components/ui/icon";
import { explore, propose, trace, witness, type Exploration, type Finding, type Step } from "@/domain/studio/states";
import { machineDiagram, stateDiagram, tla } from "@/domain/studio/state-export";
import type { ModeRule } from "@/domain/studio/format";
import { useCloud } from "@/components/cloud/data";
import { ProgressPanel } from "./progress";
import { Watch } from "./watch/view";
import { InterfaceView } from "./interfaces/view";
import { Scenarios } from "./scenarios";
import { StateChart } from "./state-chart";
import { MachineBuilder } from "./state-builder";
import { useStudio, message } from "./context";
import { Field, Head, Menu, saveFile, toggleList } from "./controls";

const modes = ["Reachability","Machines","Scenarios","Interfaces","Interlocks","Progress policy","Sensor policy","Export"] as const;
type View = typeof modes[number];
type Props = { graph: Exploration; go: (v:View) => void };
const names:Record<ModeRule["kind"],string> = {
  forbid:"Safety", reach:"Possible", recover:"Recoverable", eventually:"Progress", recur:"Recurrence"
};
function verdict(f:Finding) {
  return <span className="st-verdict" data-verdict={f.verdict}>{f.verdict === "pass" ? "Pass" : f.verdict === "fail" ? "Fail" :
    f.verdict === "inactive" ? "Inactive" : "Unknown"}</span>;
}
function result(g: Exploration) {
  return g.findings.filter((f) => f.verdict === "pass").length + "/" + g.findings.length + " rules passed";
}
function explain(f:Finding) {
  if (f.reason) return f.reason;
  if (f.verdict === "unknown") return "The search stopped before it could decide this rule.";
  const pass = f.verdict === "pass";
  switch(f.rule.kind) {
    case "forbid": return pass ? "No reachable state violates this rule." :
      "Shortest violation at S" + f.witness + ".";
    case "reach": return pass ? "The goal can be reached at S" + f.witness + "." : "No route from the initial state.";
    case "recover": return pass ? "A route to the goal exists from every reachable state." : "No route to the goal remains from S" + f.witness + ".";
    case "recur": return pass ? "Every path keeps reaching this checkpoint or stops there." :
      f.repeats === undefined ? "A path ends outside the checkpoint." : "A loop back to S" + f.repeats + " can avoid the checkpoint forever.";
    case "eventually": return pass ? "Every required path reaches the goal." :
      f.repeats === undefined ? "A path ends before the goal." : "A loop back to S" + f.repeats + " can postpone the goal forever.";
  }
}

type Route = { path: Step[]; at:number; finding?:Finding; stuck?:boolean };

function route(g:Exploration, finding?: Finding, point?:number):Route {
  const path = finding ? witness(g,finding) : trace(g,point ?? 0);
  return { path, at:path.length, finding, stuck:point !== undefined && g.deadlocks.includes(point) };
}
function start(g:Exploration) {
  const issue = g.findings.find((f) => f.verdict === "fail" && f.witness !== undefined);
  return issue ? route(g,issue) : route(g,undefined,g.deadlocks[0] ?? g.terminals[0] ?? 0);
}

export function States() {
  const { a,mode,change } = useStudio();
  const { params } = useCloud();
  const [view, select] = useState<View>(mode === "Watch" ? "Sensor policy" : mode === "Interfaces" ? "Interfaces" : mode === "Scenarios" ? "Scenarios" : params.get("panel")==="progress" ? "Progress policy" : a.network ? "Reachability" : "Machines");
  const go = (next:View) => {
    if(next === "Interfaces" && mode!=="Interfaces") change("Interfaces");
    else if(next==="Sensor policy" && mode!=="Watch") change("Watch");
    else select(next);
  };
  const g = useMemo(() => a.network && view!=="Sensor policy" && view!=="Interfaces" ? explore(a) : undefined,[a,view]);
  if (view==="Sensor policy") return <div className="st-scroll st-states">
    {toggleList(modes,view,go,"Discrete systems")}
    <Watch key={JSON.stringify(a.book)} />
  </div>;
  if (view==="Interfaces") return <div className="st-scroll st-states">
    {toggleList(modes,view,go,"Discrete systems")}
    <InterfaceView key={JSON.stringify(a.book)} />
  </div>;
  const active = g ? view : "Machines";
  return <div className="st-scroll st-states">
    {g && toggleList(modes,active,go, "Discrete systems")}
    {!g || active === "Machines" ? <MachineBuilder open={() => go("Reachability")} /> :
      active === "Scenarios" ? <Scenarios /> :
      active === "Progress policy" ? <ProgressPanel key={JSON.stringify(a.book)} graph={g} go={go}/> :
      active === "Export" ? <Export graph={g} /> :
      active === "Interlocks" ? <Interlocks graph={g} go={go} /> :
      <Reachability key={a.book.root} graph={g} go={go} />}
  </div>;
}

function Reachability({ graph:g, go }:Props) {
  const {a}=useStudio();
  const [selection, select] = useState(() => ({ graph:g, route:start(g) }));
  if (g !== selection.graph) select({ graph:g,route:start(g) });
  const { path,at,finding:f,stuck } = g === selection.graph ? selection.route : start(g);
  const [play, run] = useState(false);
  const focus = path[at-1]?.to ?? 0, node = g.nodes[focus];
  const net = g.network;
  const step = path[at-1], active = step && net.actions[step.action];
  const [number, input] = useState("");
  const failed = f?.verdict === "fail" || !!stuck;
  const open = (r:Route) => { run(false); select({ graph:g, route:r }); };
  const see = (i:number) => open(route(g,undefined,i));
  const seek = (i:number) => open({ path,at:i,finding:f,stuck });
  const first = Math.max(0,Math.min(at-5,path.length-10));
  useEffect(() => {
    if (!play) return;
    const timer = setTimeout(() => {
      if (at >= path.length-1) run(false);
      if (at < path.length) select({ graph:g, route:{ path, at:at+1, finding:f, stuck } });
    },900);
    return () => clearTimeout(timer);
  },[play,at,g,path,f,stuck]);
  useEffect(() => {
    const row = document.querySelector<HTMLElement>(".st-steps");
    const button = row?.querySelector<HTMLElement>("button[aria-pressed=true]");
    if (row && button && row.scrollWidth > row.clientWidth) {
      const pos = button.getBoundingClientRect().left - row.getBoundingClientRect().left;
      if (pos < 0 || pos + button.clientWidth > row.clientWidth) row.scrollLeft += pos - (row.clientWidth - button.clientWidth)/2;
    }
  },[at,path]);
  const title = net.regions.length + (net.regions.length === 1 ? " machine" : " machines") +
    " · " + g.nodes.length + " of " + BigInt(net.possible).toLocaleString("en-US") + " combinations reached · " + g.edges.length + " transitions";
  return <>
    <Head title={g.complete ? "Reachable states" : "Partial search"} detail={title}>
      <Action onClick={() => go("Interlocks")}><Lock />Review interlocks</Action>
      <Action onClick={() => go("Machines")}>Edit machines</Action>
    </Head>
    {!g.complete && <div className="st-block"><p>Search limit reached for {g.limit || "rule checks"}. The graph is partial. Split the system before relying on these results.</p></div>}
    <div className="st-two st-states-body">
      <div>
        <StateChart graph={g} path={path} index={at} failed={failed} focus={focus} select={see} />
        <div className="st-block st-replay">
          <div className="st-strip">
            <h3>{f?.rule.name ?? (stuck ? "Deadlock" : "Event history")}</h3>
            {f && verdict(f)}
          </div>
          {f && <p>{explain(f)}</p>}
          <div className="st-strip st-play">
            <div className="st-actions">
              <Action aria-label="Previous event" disabled={!at} onClick={() => seek(at-1)}><ArrowLeft /></Action>
              <Action disabled={!path.length} onClick={() => { if (at >= path.length) seek(0); run(!play); }}>
                <PlayCircle />{play ? "Pause" : "Replay"}
              </Action>
              <Action aria-label="Next event" disabled={at === path.length} onClick={() => seek(at+1)}><ArrowRight /></Action>
            </div>
            <small>Step {at} / {path.length}</small>
          </div>
          <div className="st-steps" role="group" aria-label="Event sequence">
            {Array.from({length:Math.min(path.length+1,11)},(_,j) => first+j).map((i) => {
              const s = path[i-1], action = s && net.actions[s.action];
              return <SurfaceButton key={i} aria-pressed={i===at} onClick={() => seek(i)} title={action?.id}>
                <small>{i === 0 ? "S0" : i + " → S" + s.to}</small>
                <span>{action?.name ?? "Initial"}</span>
              </SurfaceButton>;
            })}
          </div>
        </div>
        <div className="st-block">
          <div className="st-strip"><h3>System rules</h3><span>{result(g)}</span></div>
          <div className="st-loop-list">
            {!g.findings.length && <p>No rules yet. Define a safety condition or a goal in Machines.</p>}
            {g.findings.map((item) => <SurfaceButton key={item.rule.id} surface="studioRow" aria-pressed={f === item}
              onClick={() => { open(route(g,item)); document.querySelector(".st-states")?.scrollTo(0,0); }}>
              <span className="st-clip">{item.rule.name}<small>{names[item.rule.kind]} · {item.rule.id}</small></span>
              {verdict(item)}<ChevronRight />
            </SurfaceButton>)}
            <SurfaceButton surface="studioRow" aria-pressed={!!stuck} disabled={!g.deadlocks.length}
              onClick={() => see(g.deadlocks[0])}><span className="st-clip">Unexpected stops<small>{g.terminals.length} terminal states</small></span>
              <span className="st-verdict" data-verdict={g.deadlocks.length ? "fail" : g.limit ? "unknown" : "pass"}>
                {g.deadlocks.length} deadlocks{g.limit ? " seen" : ""}</span>
            </SurfaceButton>
          </div>
          <p>Every enabled event can occur. A path can keep looping even if an exit exists. These checks depend on the declared events and guards. Physical measurements run separately.</p>
        </div>
      </div>
      <aside>
        <div className="st-block">
          <div className="st-strip"><h3>State S{focus}</h3>
            <SurfaceButton onClick={() => see(0)}><ArrowCounterclockwise />Reset</SurfaceButton></div>
          <p aria-live="polite">{active ? active.name + " · " + (active.external ? "external" : "controlled") : "Initial state"}</p>
          {net.regions.map((m) => {
            const value = m.states[node.state[m.index]], before = step && m.states[g.nodes[step.from].state[m.index]];
            return <div key={m.path} className="st-result">
              <div>{m.name}<small>{m.path || "root"}</small></div>
              <div className="st-status-text">{before && before !== value && <small>{before.name} →</small>}<strong>{value.name}</strong></div>
            </div>;
          })}
          {active && active.moves.length > 1 && <small>{active.moves.length} machines move together</small>}
        </div>
        {!!a.book.scenarios?.length && <div className="st-block"><Action onClick={() => go("Scenarios")}>Simulate events over time</Action></div>}
        <div className="st-block st-loop-list">
          <div className="st-strip"><h3>Enabled events</h3><span>{node.out.length}</span></div>
          {node.out.map((s) => {
            const act = net.actions[s.action];
            return <SurfaceButton key={act.id} surface="studioRow" disabled={at >= 24000} title={act.id}
              onClick={() => open({ path:[...path.slice(0,at),s], at:at+1 })}>
              <span className="st-clip">{act.name}<small>{act.external ? "External" : "Controlled"} · {act.id}</small></span>
              <span>S{s.to}</span><ArrowRight />
            </SurfaceButton>;
          })}
          {!node.complete ? <p>The search stopped here. Events may be missing.</p> :
            node.terminal ? <p>Terminal state. All machines have finished.</p> :
            !node.out.length && <p>Deadlock. Machines are waiting but no event can occur.</p>}
          {!!node.out.length && <p>Choose an event to try a different path from S{focus}.</p>}
        </div>
        {g.nodes.length > 42 && <form className="st-block st-list" onSubmit={(e) => { e.preventDefault(); see(Number(number)); }}>
          <Field label="Jump to state number" type="number" step="1" required min={0} max={g.nodes.length-1} value={number} onChange={(e) => input(e.target.value)} />
          <Action type="submit">Show shortest route</Action>
        </form>}
        {!!g.unseen.length && <div className="st-block st-list"><h3>{g.limit ? "Unseen" : "Unreachable"} machine states · {g.unseen.length}</h3>
          {g.unseen.slice(0,24).map((u) => <small key={u.path + "/" + u.state}>{u.path || "root"} · {u.state}</small>)}</div>}
      </aside>
    </div>
  </>;
}

function Interlocks({ graph:g,go }:Props) {
  const { a,update } = useStudio();
  const analysis = useMemo(() => {
    try { return { proposal:propose(a,g) }; } catch(e) { return { error:message(e) }; }
  },[g,a]);
  const { plan,next,book } = analysis.proposal ?? {};
  const active = g.network.actions.filter((act) => act.blocks.length > 0);
  return <>
    <Head title="Safety interlocks" detail="Prevent forbidden states and deadlocks while keeping every safe option open.">
      <Action onClick={() => go("Reachability")}>Back to states</Action>
    </Head>
    <div className="st-two">
      <div>
        <div className="st-block st-list">
          <h3>{plan?.blocks.length ? "Proposed controls" : "Control analysis"}</h3>
          {plan?.blocks.map((b,i) => <div className="st-result" key={i}>
            <div>Block <strong>{b.event}</strong> when {b.when.map((p) => (p.path || "root") + " is " + p.state).join(" and ")}</div>
          </div>)}
          {next && book && <>
            <p>{plan!.cut} {plan!.cut===1 ? "transition removed" : "transitions removed"}. {next.nodes.length} of {g.nodes.length} reachable states remain.</p>
            <div className="st-strip"><h3>Recheck</h3><span>{result(next)}</span></div>
            {next.findings.map((f,i) => <div key={f.rule.id} className="st-result">
              <div>{f.rule.name}<small>{explain(f)}</small></div>
              {verdict(g.findings[i])}<span>→</span>{verdict(f)}
            </div>)}
            {!next.ok && <p>Some goals still need work. Safety alone cannot guarantee progress.</p>}
            <Action primary onClick={() => { if (update(() => book,"Applied interlock to the draft")) go("Reachability"); }}>Apply to draft</Action>
          </>}
          {analysis.error && <p role="alert">{analysis.error}</p>}
          {!next && plan && <p>{plan.reason || "No additional blocks are needed for the declared safety rules and deadlocks."}</p>}
        </div>
        {!!active.length && <div className="st-block st-list">
          <h3>Active interlocks</h3>
          {active.map((act) => <div key={act.id}><strong>{act.id}</strong>{act.blocks.map((c,i) =>
            <p key={i}>{c.map((p) => {
              const r = g.network.regions[p.region];
              return (r.path || "root") + (p.not ? " is not " : " is ") + r.states[p.state].id;
            }).join(" and ")}</p>)}</div>)}
          <Action onClick={() => go("Machines")}>Edit conditions</Action>
        </div>}
      </div>
      <aside className="st-block st-list">
        <h3>Scope</h3>
        <p>{g.network.rules.filter((r) => r.kind==="forbid").length} safety rules · {g.network.actions.filter((act) => act.external).length} external events</p>
        <p>External events stay available whenever the model enables them. A control can block a decision before it leads to an unavoidable failure.</p>
        <p>Review each condition, including how it affects progress. Applying the proposal edits this model only. Use Undo to restore the prior draft.</p>
      </aside>
    </div>
  </>;
}

function Export({graph:g}: Pick<Props,"graph">) {
  const { a,scope } = useStudio();
  const [path,choose] = useState(g.network.regions.find((r) => r.path === scope.path)?.path ?? g.network.regions[0].path);
  const [format,tab] = useState("TLA+");
  const spec = useMemo(() => tla(g.network),[g]);
  const large = g.nodes.length > 100 || g.edges.length > 350;
  const options = ["TLA+", "Safety", ...(spec.temporal ? ["Progress"] : []), ...(!large ? ["State graph"] : []),"Machine"];
  const i = Math.max(0,g.network.regions.findIndex((r) => r.path === path));
  const mode = options.includes(format) ? format : options[0];
  const [file,content] = mode === "TLA+" ? ["FabricSystem.tla",spec.module] :
    mode === "Safety" ? ["FabricSystem.cfg",spec.config] :
    mode === "Progress" ? ["Progress.cfg",spec.temporal!] :
    mode === "Machine" ? [(path || "root") + ".mmd",machineDiagram(g.network,i)] :
    [a.book.root + "-states.mmd",stateDiagram(g)];
  const chart = file.endsWith(".mmd");
  return <div className="st-state-export">
    <Head title={chart ? "Mermaid state diagrams" : "Independent model checking"} detail={chart ?
      "Diagrams show structure. Use the TLA+ module for guards and interlocks." :
      "Download the module and a configuration together. Check safety and deadlocks separately from progress. Reach and recovery stay in Fabric1."}>
      <Action onClick={() => saveFile(file,content,"text/plain")}><Download />{file}</Action>
    </Head>
    {toggleList(options,mode,tab,"Verification files")}
    {mode === "Machine" ? <div className="st-block">
      <Menu label="Machine" value={path} choose={choose} options={g.network.regions.map((r) => ({ label:r.name + " · " + (r.path || "root"),value:r.path }))} />
    </div> : !chart && <div className="st-block">
      <small>With the official TLC jar in the same directory</small>
      <code>java -cp tla2tools.jar tlc2.TLC -config {mode === "Progress" ? "Progress.cfg" : "FabricSystem.cfg"} FabricSystem</code>
      {large && <small>Full Mermaid graph omitted for size. Choose Machine to export one at a time.</small>}
    </div>}
    <div className="st-editor"><Textarea aria-label={file} readOnly spellCheck={false} density="code" wrap="off" value={content} /></div>
  </div>;
}
