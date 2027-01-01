"use client";

import dynamic from "next/dynamic";
import { ViewBoundary, ViewLoading } from "@/components/ui/view-loading";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import useSWR from "swr";
import { useShell } from "@/components/shell/preferences";
import { fetcher } from "@/lib/swr";
import type { Release, StudyRecord } from "@/domain/studio/release";
import { Action, CloudLink } from "@/components/cloud/ui";
import { useCloud } from "@/components/cloud/data";
import { SurfaceButton } from "@/components/ui/button";
import { Add, ArrowUndo, ArrowRight, ChevronDown, ChevronRight, Dismiss, Folder, PanelLeft, PlayCircle, Saved } from "@/components/ui/icon";
import { assemble, type Assembly } from "@/domain/studio/assemble";
import { analyze, type Report } from "@/domain/studio/evaluate";
import { extract, sameContent } from "@/domain/studio/composition";
import { trail } from "@/domain/studio/projection";
import { example, blank } from "@/domain/studio/examples";
import type { Study } from "@/domain/studio/study";
import { parentOf, within, type Book } from "@/domain/studio/format";
import { chime } from "@/lib/sounds";
import { MODES, message, StudioContext, Tool, type StudioState, type Mode, type Revision, type Selection } from "./context";
import { ViewMenu } from "./view-menu";
import { Atlas } from "./atlas";
import { CompactMap } from "./mobile";
import { useLevels } from "./levels/state";
import { Inspector } from "./inspector";
import { Timeline } from "./plot";
import { Library, useLibrary, type Session } from "./library";
import { Pages } from "./pages";
import { saveFile } from "./controls";
import "./studio.css";

const Schematic = dynamic(() => import("./schematic").then((m) => m.Schematic), { loading: ViewLoading });
const JointCapacity = dynamic(() => import("./scale/page").then(m=>m.JointCapacity), { loading: ViewLoading });
const InstalledModes = dynamic(() => import("./modes/page").then(m=>m.InstalledModes), { loading: ViewLoading });
const Wiring = dynamic(() => import("./wiring/page").then(m=>m.Wiring), { loading: ViewLoading });
const PortContracts = dynamic(() => import("./contracts/page").then(m=>m.ContractPage), { loading: ViewLoading });
const MergeReview = dynamic(() => import("./merge/view").then(m=>m.MergeReview), { loading: ViewLoading });
const Structure = dynamic(() => import("./structure/page").then((m) => m.Structure), { loading: ViewLoading });

const subscribe = () => () => undefined;
const browser = () => true, server = () => false;
function run(a: Assembly, exercise?:string) {
  try { return { report: analyze(a,{},exercise || undefined), error: "" }; }
  catch (e) { return { error: message(e), report: undefined }; }
}
function defaultPlot(a: Assembly, path: string, selected: string) {
  return a.variables.has(selected) && a.variables.get(selected)?.part.kind !== "cloud" ? selected :
    a.goals.find((m) => m.scope === path)?.variable ??
    [...a.variables.values()].find((v) => within(v.path, path) && v.part.kind === "stock")?.path ??
    [...a.variables.values()].find((v) => within(v.path, path) && v.part.kind !== "cloud")?.path ?? "";
}
type StudioProps = { session?: Session; start?: string };
export function Studio(props: StudioProps) {
  const { params, guest } = useCloud();
  const { workspaceId } = useShell();
  const study = params.get("study"), requested = params.get("id");
  const search=params.get("sweep");
  const key = !guest && (study || requested || search) ? ["/studio/open", workspaceId, study, requested,search] : null;
  const { data, error } = useSWR(key, async () => {
    const record = study ? await fetcher<StudyRecord>("/api/studio?study=" + encodeURIComponent(study)) : undefined;
    const open=search?await fetcher<import("@/domain/studio/sweep/types").Header>("/api/studio/sweep?id="+encodeURIComponent(search)):undefined;
    const id = open?.quote.release ?? record?.release ?? requested ?? "";
    const version = await fetcher<Release>("/api/studio?id=" + encodeURIComponent(id));
    return { version, record };
  }, { shouldRetryOnError: false, revalidateOnFocus: false });
  const local=guest && study ? props.session?.study(study) : undefined;
  const localSearch=guest&&search?props.session?.sweeps.get(search):undefined;
  const localVersion=guest ? props.session?.find(localSearch?.plan.quote.release ?? local?.release ?? requested ?? "") : undefined;
  if (guest && (study || requested || search) && (!localVersion || study && !local || search && !localSearch)) return <div className="st-block st-list">
    <p role="alert">This record is unavailable in the current tab and workspace.</p>
    <CloudLink href="/studio">Open system studio</CloudLink>
  </div>;
  if (key && !data) return <div className="st-block st-list">
    {error ? <><p role="alert">{message(error)}</p><CloudLink href="/studio">Open system studio</CloudLink></> : <p role="status">Opening system…</p>}
  </div>;
  return <Editor key={JSON.stringify([workspaceId, requested, study, search, params.get("example")])} {...props}
    version={localVersion ?? data?.version} record={local ?? data?.record} />;
}
function Editor({ session, start, version, record }: StudioProps & { version?: Release; record?: StudyRecord }) {
  const { params, guest } = useCloud();
  const ready = useSyncExternalStore(subscribe, browser, server);
  const seed = params.get("example") ?? start;
  const [current, set] = useState<Revision>(() => version ? { book: version.book, release: version.id } : params.has("example") ? { book: seed === "blank" ? blank("Untitled system") : example(seed) } :
    session?.read() ?? { book: seed === "blank" ? blank("Untitled system") : example(seed) });
  const [past, undo] = useState<Revision[]>([]);
  const [future, redo] = useState<Revision[]>([]);
  const [mode, change] = useState<Mode>(() => params.has("sweep")?"Sweep":record ? (record.study.spec.sizing ? "Sizing" : record.study.schedules ? "Schedules" : record.study.resilience ? "Resilience" : record.study.fit ? "Calibration" : record.study.search ? "Architecture" : "Experiment") : MODES.find((k) => k.toLowerCase() === params.get("view")) ?? ((["Wiring", "Modes", "Scale", "Contracts", "Library", "Build", "Capacity", "Reliability", "Architecture", "Sweep", "Sizing", "Invariance", "Adaptive", "Joint", "Signals", "Stability", "Calibration", "Resilience", "Schedules", "Decisions", "Experiment", "Evidence", "Impact", "Interfaces", "Watch", "Scenarios", "Contributions", "Transition", "Response", "Placement", "Timing", "Sensitivity", "Tuning", "Continuous", "Choice", "Sharing", "Origins"] as const).find((k) => k.toLowerCase() === params.get("view")) ?? "Map"));
  const [transition,keepTransition]=useState<StudioState["transition"]>();
  const [schedulePlan,planSchedules]=useState<StudioState["schedulePlan"]>();
  const [policy,keepPolicy]=useState<StudioState["policy"]>();
  const [policyTrial,keepPolicyTrial]=useState<StudioState["policyTrial"]>();
  const [placement, keepPlacement] = useState<StudioState["placement"]>();
  const [response,reportResponse]=useState<StudioState["response"]>();
  const [decision,decide]=useState<StudioState["decision"]>();
  const [study, setStudy] = useState<Study | undefined>(record?.study);
  const [recorded,setRecord]=useState<StudyRecord|undefined>(record);
  function remember(next?:Study,receipt?:StudyRecord) {
    if (!next || next!==study) decide(undefined);
    setStudy(next);
    setRecord(receipt);
  }
  const [sensitivityTarget,focusSensitivity] = useState<number>();
  const [timingPath,focusTiming] = useState(params.get("contract") ?? "");
  const [exercise,rehearse] = useState(record ? record.study.spec.exercise ?? "" :
    params.get("exercise") ?? (params.get("example")==="transfers" ? "recurring" : ""));
  const [where, visit] = useState(params.get("scope") ?? "");
  const [item, pick] = useState<Selection>({ path: where });
  const showLevels=mode==="Map"&&params.get("panel")==="levels";
  const [tab, choose] = useState<"overview" | "outline" | "properties" | "levels">(showLevels?"levels":"overview");
  const [inspector, toggle] = useState(true);
  const [compactView, showMap] = useState(showLevels);
  const [channel, plot] = useState("");
  const [cursor, seek] = useState<number>(Infinity);
  const [reference, pin] = useState<Report>();
  const [status, tell] = useState({ text: "", issue: false });
  const [libraryMode, openLibrary] = useState<"open" | "insert">("open");
  const lib = useLibrary(session);
  const a = useMemo(() => assemble(current.book), [current.book]);
  const activeScenario = a.book.scenarios?.find((s) => s.id===exercise);
  const timedExercise = a.timing?.length ? activeScenario?.id : undefined;
  const { report, error } = useMemo(() => run(a,timedExercise), [a,timedExercise]);
  const scope = a.scopes.get(where) ?? a.root;
  const levels=useLevels(a,scope,showLevels);
  const choosePanel: StudioState["choose"] = panel=>{
    if(panel==="levels"){
      if(!levels.view)levels.reset();
      showMap(true);toggle(true);
    }
    choose(panel);
  };
  const selected = a.variables.has(item.path) || a.scopes.has(item.path) ? item : { path: scope.path };
  const step = Math.min(cursor, (report?.run.times.length ?? 1) - 1);
  const time = report?.run.times[step] ?? a.book.time.start;
  const active = defaultPlot(a, scope.path, channel);
  const dirty = !!current.message;
  const notify = (text: string, issue = false) => tell({ text, issue });
  const [editing, startEdit] = useState(0);
  const edit: StudioState["edit"] = (path, wire) => {
    const owner = wire?.scope ?? (path ? parentOf(path) : scope.path);
    visit(owner); pick({ path: path ?? owner, wire: wire?.id });
    change("Build"); startEdit((n) => n + 1);
  };
  const go = (next: Mode) => { if (next === "Build") return edit(); change(next); if (next === "Library") openLibrary("open"); };
  const clear = (path: string) => { pick({ path }); choose("overview"); plot(""); };
  const enter: StudioState["enter"] = (path, view) => {
    visit(path); clear(path);
    if (typeof document !== "undefined") document.querySelector(".st-body")?.scrollTo(0, 0);
    change(view ?? (mode === "Structure" || mode === "Matrix" || mode === "Schematic" || mode === "Balance" || mode === "Sharing" || mode === "Origins" || mode === "Invariance" || mode === "Adaptive" || mode === "Joint" || mode === "Signals" || mode === "Interfaces" || mode === "Watch" || mode === "Stability" ? mode : "Map"));
  };
  const select: StudioState["select"] = (path, wire) => {
    if (mode !== "Map" && mode !== "Schematic") change("Map");
    if (!within(path, scope.path)) visit(wire?.scope ?? parentOf(path));
    if(levels.focus)levels.locate(levels.focus);
    pick({ path, wire: wire?.id }); toggle(true); choose("properties");
    requestAnimationFrame(() => {
      const panel = document.querySelector(".st-inspector");
      if (panel && panel.getBoundingClientRect().top > innerHeight * .55) panel.scrollIntoView({ block: "start" });
    });
    if (wire) plot(wire.source); else if (a.variables.has(path)) plot(path);
  };

  useEffect(() => {
    session?.keep(current);
  }, [session, current]);
  useEffect(() => {
    if (!status.text || status.issue) return;
    const id = window.setTimeout(() => tell({ text: "", issue: false }), 3600);
    return () => window.clearTimeout(id);
  }, [status]);

  function commit(revision: Revision) {
    undo((items) => [...items.slice(-29), current]);
    redo([]); set(revision); seek(Infinity); remember(undefined);
  }
  function restore(next: boolean) {
    const source = next ? future : past;
    if (!source.length) return;
    (next ? undo : redo)((items) => [...items, current]);
    (next ? redo : undo)(source.slice(0, -1));
    remember(undefined); set(source.at(-1)!); clear(""); visit(""); change(mode === "Wiring" || mode === "Modes" || mode === "Scale" || mode === "Contracts" || mode === "States" || mode === "Reliability" || mode === "Architecture" || mode === "Sweep" || mode === "Calibration" || mode === "Resilience" || mode === "Schedules" || mode === "Decisions" || mode === "Response" || mode === "Contributions" || mode === "Transition" || mode === "Timing" || mode === "Sensitivity" || mode === "Tuning" || mode === "Continuous" || mode === "Choice" || mode === "Checks" || mode === "Placement" || mode === "Sharing" || mode === "Balance" || mode === "Origins" || mode === "Invariance" || mode === "Adaptive" || mode === "Joint" || mode === "Signals" || mode === "Interfaces" || mode === "Watch" || mode === "Stability" ? mode : "Map"); pin(undefined); seek(Infinity); notify("");
  }
  const load: StudioState["load"] = (book, release, historyInput, wiringInput) => {
    const next = assemble(book).book;
    commit({ book: next, release, historyInput, wiringInput });
    enter("", "Map"); notify(""); pin(undefined); focusTiming(""); focusSensitivity(undefined); rehearse("");
  };
  const update: StudioState["update"] = (fn, note = "Updated system", view, path, historyInput) => {
    try {
      const book = assemble(fn()).book;
      if (!sameContent(current.book, book)) {
        if (!reference && report) pin(report);
        commit({ book, release: current.release, message: note, historyInput });
      }
      if (view) go(view);
      if (path !== undefined) { visit(path); clear(path); }
      notify(note);
      return true;
    } catch (e) { notify(message(e), true); return false; }
  };
  async function save(path: string) {
    try {
      const record = await lib.save(extract(a, path), path ? undefined : current.release);
      if (!path) set((latest) => latest === current ? { book: latest.book, release: record.id, historyInput: latest.historyInput, wiringInput: latest.wiringInput } : latest);
      chime(Saved);
      notify(record.name + " saved to the " + (guest ? "sample" : "workspace") + " library.");
    } catch (e) { notify(message(e), true); }
  }
  const library = () => { openLibrary("insert"); change("Library"); };
  const model: StudioState = {
    historyInput:current.historyInput, wiringInput:current.wiringInput,
    a, scope, selected, report, error, step, time, active, enter, select, edit, choose:choosePanel, levels, plot, dirty,
    exercise:activeScenario?.id ?? "", rehearse, timingPath, focusTiming, sensitivityTarget, focusSensitivity,
    transition:transition&&sameContent(transition.book,a.book)?transition:undefined,keepTransition,
    schedulePlan:schedulePlan && sameContent(schedulePlan.book,a.book)?schedulePlan:undefined,planSchedules,
    session,record:recorded,study, remember,decision,decide,response,reportResponse,placement,keepPlacement,policy,keepPolicy,policyTrial,keepPolicyTrial, saved: current.release, reference, pin, mode, change: go, save, notify, load, update, seek, library
  };
  const graph = mode === "Map" || mode === "Schematic";
  const currentTab = ["Experiment", "Capacity", "Reliability", "Architecture", "Sweep", "Sizing", "Invariance", "Adaptive", "Joint", "Signals", "Stability", "Calibration", "Resilience", "Schedules", "Decisions", "Evidence", "Placement", "Timing", "Sensitivity", "Tuning", "Continuous", "Choice"].includes(mode) ? "Checks" : mode === "Contracts" || mode === "Wiring" || mode === "Modes" || mode === "Scale" ? "Structure" : mode === "Impact" ? "Matrix" : mode === "Scenarios" || mode === "Interfaces" || mode === "Watch" ? "States" : mode === "Contributions" || mode === "Transition" ? "Behavior" : mode === "Response" ? "Feedback" : mode === "Sharing" || mode === "Origins" ? "Balance" : mode;
  const checks = (report?.tested ?? 0) + (report?.demands.length ?? 0);
  const passes = (report?.passed ?? 0) + (report?.demands.filter((x) => x.fits && x.declared === x.shares.length).length ?? 0);
  useEffect(() => {
    const active = document.querySelector(".st-switch button[aria-pressed=true]");
    if (active && active.parentElement && (active.getBoundingClientRect().right > active.parentElement.getBoundingClientRect().right ||
        active.getBoundingClientRect().left < active.parentElement.getBoundingClientRect().left))
      active.scrollIntoView({ block: "nearest", inline: "nearest" });
    const crumbs = document.querySelector(".st-path nav");
    if (crumbs) crumbs.scrollLeft = crumbs.scrollWidth;
  }, [scope.path, currentTab]);
  return <StudioContext.Provider value={model}>
    <div className="studio" data-ready={ready} data-compact-map={compactView} data-inspector={inspector && graph}>
      <div className="st-head">
        <SurfaceButton surface="studioTitle" aria-label={"Choose system, " + a.root.name} onClick={() => go("Library")}>
          <span className="st-clip">{a.root.name}</span><ChevronDown />
        </SurfaceButton>
        <span className="st-edition">{dirty ? "Edited" : current.release ? "Saved" : guest ? "Sample" : "Draft"}</span>
        <div className="st-tools st-history">
          <Tool title="Undo" onClick={() => restore(false)} disabled={!past.length}><ArrowUndo /></Tool>
          <Tool title="Redo" onClick={() => restore(true)} disabled={!future.length}><ArrowRight /></Tool>
        </div>
        <div className="grow" />
        <div className="st-tools">
          <SurfaceButton onClick={() => go("Library")} aria-pressed={mode === "Library"} aria-label="System library"><Folder /><span>Library</span></SurfaceButton>
          <SurfaceButton onClick={() => save("")} disabled={lib.busy || !lib.editable} aria-label="Save version"><Saved /><span>Save version</span></SurfaceButton>
          <Action onClick={() => go("Build")} aria-label="Add part"><Add /><span>Add part</span></Action>
          {!a.variables.size && a.network ? <Action primary onClick={() => { change("States"); notify("State model valid. Open Reachability to review results."); }}>
            <PlayCircle />States</Action> : <Action primary disabled={!a.variables.size} onClick={() => { set({ ...current, book: structuredClone(current.book) }); seek(Infinity); change("Checks"); chime(PlayCircle); }}>
            <PlayCircle />Simulate
          </Action>}
        </div>
      </div>
      <div className="st-switch">
        <nav className="st-tabs" aria-label="System views">
          {MODES.map((name) => <SurfaceButton key={name} aria-label={name==="Review"?"Review versions":undefined} aria-pressed={currentTab === name} onClick={() => change(name)}>
            {name}{name === "Checks" && mode !== "Invariance" && mode !== "Adaptive" && mode !== "Joint" && mode !== "Signals" && mode !== "Stability" && !!checks && <span title="Nominal readings">{passes}/{checks}</span>}
          </SurfaceButton>)}
        </nav>
        <ViewMenu active={currentTab}/>
        {graph && <Tool title={inspector ? "Hide inspector" : "Show inspector"} pressed={inspector} onClick={() => toggle(!inspector)}><PanelLeft /></Tool>}
      </div>
      {(status.text || error) && <div role={status.issue || error ? "alert" : "status"} className="st-notice" data-error={!!(status.issue || error)}>
        <span>{status.text || error}</span>
        {!status.text && error && <SurfaceButton onClick={() => go("Source")}>Review source</SurfaceButton>}
        {status.text && <Tool title="Dismiss message" onClick={() => notify("")}><Dismiss /></Tool>}
      </div>}
      <div className="st-body">
        <div className="st-deck">
          {mode !== "Library" && mode !== "Review" && mode !== "Wiring" && mode !== "Modes" && mode !== "Scale" && mode !== "Contracts" && <div className="st-path">
            <nav aria-label="System boundary">
              {trail(a, scope.path).map(({ id, name }) => <span key={id}>{id && <ChevronRight />}
                <SurfaceButton surface="studioCrumb" onClick={() => enter(id)} aria-current={scope.path === id ? "page" : undefined}>{name}</SurfaceButton></span>)}
            </nav>
            <span className="grow" />
            {mode === "Map" && !!scope.definition.parts.length && <div className="st-phone-switch"><SurfaceButton onClick={() => showMap(!compactView)}>{compactView ? "Show list" : "Show network"}</SurfaceButton></div>}
            <span className="st-depth">{a.scopes.size} {a.scopes.size === 1 ? "system" : "systems"} · {a.wires.length} {a.wires.length === 1 ? "link" : "links"}</span>
            <SurfaceButton onClick={library}><Add /> Insert system</SurfaceButton>
          </div>}
          {mode === "Map" ? <>{!!scope.definition.parts.length && <CompactMap />}<Atlas key={scope.path} /></> :
            <ViewBoundary key={mode} back={() => go("Map")} download={() => saveFile(a.book.root + ".json", JSON.stringify(a.book, null, 2))}>
              {mode === "Scale" ? <JointCapacity /> : mode === "Modes" ? <InstalledModes /> : mode === "Wiring" ? <Wiring /> : mode === "Contracts" ? <PortContracts /> : mode === "Review" ? <MergeReview library={lib} /> : mode === "Structure" ? <Structure /> : mode === "Schematic" ? <Schematic key={scope.path} /> : mode === "Library" ? <Library data={lib} insert={libraryMode === "insert"} /> : <Pages key={mode + ":" + scope.path + ":" + editing} />}
            </ViewBoundary>}
          {graph && !!report && active && <Timeline />}
        </div>
        {graph && inspector && <Inspector tab={tab==="levels"&&mode!=="Map"?"overview":tab} />}
      </div>
      <div className="st-foot">{mode==="Choice"?<span>Policy review · Local draft</span>:mode==="Continuous"?<span>Elapsed time · {a.book.time.unit}</span>:mode==="Stability"?<span>Model clock · Δt {a.book.time.dt} {a.book.time.unit}</span>:<>
          <span>{a.book.method.toUpperCase()} · {a.book.time.start}–{a.book.time.stop} {a.book.time.unit} · Δt {a.book.time.dt}</span>
          <span>{report ? report.run.times.length.toLocaleString("en-US") + " samples" : "Simulation unavailable"}</span>
        </>}
        {timedExercise && <span title={activeScenario?.name}>{timedExercise}</span>}
        <span className="grow" />
        <CloudLink href="/systems">Agent systems</CloudLink>
        <CloudLink href="/dashboard">Workflows</CloudLink>
      </div>
    </div>
  </StudioContext.Provider>;
}
