"use client";

import dynamic from "next/dynamic";
import { ViewBoundary, ViewLoading } from "@/components/ui/view-loading";
import { Suspense, use, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { SWRConfig, useSWRConfig } from "swr";
import { SideResizer } from "@/components/shell/side-resizer";
import { SearchDialog, useSearchDialog } from "@/components/shell/search-dialog";
import { chime } from "@/lib/sounds";
import { NAV_GROUPS } from "@/components/shell/nav-config";
import { NavigationDrawer } from "@/components/ui/dialog";
import { BookOpen, ChevronRight, DarkTheme, Dismiss, Navigation, PanelLeft, PlayCircle, Search } from "@/components/ui/icon";
import { Button, SurfaceButton } from "@/components/ui/button";
import { CloudContext, useCloud, useRecord, type Transport } from "@/components/cloud/data";
import { Studio } from "@/components/studio/studio";
import type { Walk } from "@/domain/simulation/paths";
import type { AssignmentBook } from "../../../integrations/fabric1/assignment.mjs";
import { CreateSpace, makeSpace, Picker, SampleNotifications, SampleSettings, type Directory } from "./space-controls";

import type {ToolAccess} from "@/lib/protocol/access";

type Catalog = { book: AssignmentBook; catalog: ToolAccess[] };
type CatalogSource = Catalog | { loadCatalog: () => Promise<Catalog> };
const ProjectsView = dynamic(() => import("@/components/cloud/projects").then((m) => m.ProjectsView), { loading: ViewLoading });
const SystemsView = dynamic(() => import("@/components/cloud/systems").then((m) => m.SystemsView), { loading: ViewLoading });
const Agents = dynamic(() => import("@/components/cloud/agents").then((m) => m.Agents), { loading: ViewLoading });
const WorkMap = dynamic(() => import("@/components/cloud/work-map").then((m) => m.WorkMap), { loading: ViewLoading });
const EvaluationsView = dynamic(() => import("@/components/cloud/evaluations").then((m) => m.EvaluationsView), { loading: ViewLoading });
const Monitor = dynamic(() => import("@/components/cloud/monitor").then((m) => m.Monitor), { loading: ViewLoading });
const WorkflowPreview = dynamic(() => import("./workflow-preview").then((m) => m.WorkflowPreview), { loading: ViewLoading });

const paths = ["/studio", "/dashboard", "/projects", "/map", "/systems", "/agents", "/evaluations", "/monitor", "/settings"];
const groups = NAV_GROUPS.filter((g) => !g.adminOnly).map((g) => ({
  label: g.label, items: g.items.filter(({ href }) => paths.includes(href))
}));
const pages = groups.flatMap((g) => g.items);
const current = () => location.hash.slice(1) || "/studio";
const subscribe = (changed: () => void) => {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
};
const go = (href: string) => { window.location.hash = href; };
const serverRoute = () => "/studio";

type MenuProps = { directory: Directory; search: () => void; create: () => void; };
function Menu({ directory, search, create, rail, close, mobile = false, toggle }: MenuProps & {
  rail: boolean; close: () => void; mobile?: boolean; toggle: () => void;
}) {
  const { route } = useCloud();
  return <>
    <div className="fabric-sidehead">
      <Picker directory={directory} rail={rail} close={close} create={create} />
      <SurfaceButton surface="icon" onClick={mobile ? close : toggle}
        title={mobile ? "Close navigation" : rail ? "Expand sidebar" : "Collapse sidebar"}
        aria-label={mobile ? "Close navigation" : rail ? "Expand sidebar" : "Collapse sidebar"}>
        {mobile ? <Dismiss /> : <PanelLeft />}
      </SurfaceButton>
    </div>
    <nav className="fabric-sections" aria-label="Sample workspace">
      <SurfaceButton type="button" surface="row" title="Search" aria-label="Search workspace" onClick={() => { close(); search(); }}>
        <Search />{!rail && <><span>Search</span><kbd>⌘ K</kbd></>}
      </SurfaceButton>
      {groups.map((group) => ({ ...group, items: group.items.filter((item) => !directory.space.settings.hidden.includes(item.href)) }))
        .map((group, i) => group.items.length > 0 && <div key={i} className="sample-group">
        {group.label && !rail && <div className="fabric-group">{group.label}</div>}
        {group.items.map(({ href, label, icon: Icon }) => <a href={"#" + href} key={href} title={label} aria-label={label}
          aria-current={route.startsWith(href) ? "page" : undefined} className="fabric-row" onClick={close}>
          <Icon />{!rail && <span>{label}</span>}
        </a>)}
      </div>)}
    </nav>
    <div className="fabric-sidefoot">
      <a href="https://docs.admetos.si/pipes" target="_blank" rel="noreferrer" className="fabric-row" title="Docs" aria-label="Docs">
        <BookOpen />{!rail && <span>Docs</span>}
      </a>
      {!rail && <div className="sample-note">Changes stay in this tab.</div>}
    </div>
  </>;
}

function SampleSearch({ controller }: { controller: ReturnType<typeof useSearchDialog> }) {
  const { data } = useRecord("overview");
  return <SearchDialog controller={controller} isAdmin={false} sample={{ data, pages }} />;
}

function CatalogView({ source, page, view, directory, create }: {
  source: CatalogSource; page: string; view: string | null; directory: Directory; create: () => void;
}) {
  const { book, catalog } = "loadCatalog" in source ? use(source.loadCatalog()) : source;
  if (page === "/map") return <WorkMap book={book} />;
  if (page === "/agents") {
    const skills = Object.entries(book.skills).map(([name,{description}])=>({name,description}));
    return <Agents skills={skills} />;
  }
  return <SampleSettings book={book} fleet={view==="fleet"} assignment={view==="assignment"} catalog={catalog}
    access={view==="access"} directory={directory} create={create} items={pages} />;
}

function Workspace({ source, directory }: { source: CatalogSource; directory: Directory }) {
  const { mutate } = useSWRConfig();
  const { resolvedTheme, setTheme } = useTheme();
  const { space, update } = directory;
  const { compact, rail, motion, width } = space.settings;
  const search = useSearchDialog();
  const [creating, setCreating] = useState(false);
  const create = () => setCreating(true);
  const [drawer, setDrawer] = useState(false);
  const [notice, setNotice] = useState("");
  const { sample } = space;
  const hash = useSyncExternalStore(subscribe, current, serverRoute);
  const [path, query] = hash.split("?");
  const page = paths.find((href) => path === href || (href === "/projects" && path.startsWith("/projects/"))) ?? "/dashboard";
  const route = page === "/dashboard" ? page : path;
  const transport: Transport = { actor: "guest", guest: true, route, params: new URLSearchParams(query), go,
    get sampleInvoices() { return sample().sampleInvoices; },
    exampleShadow: async (version) => {
      sample().exampleShadow(version);
      chime(PlayCircle);
      await mutate((key) => typeof key === "string" && key.startsWith("guest:"));
    },
    get sampleReplay() { return sample().sampleReplay; },
    exampleStress:async()=>{
      const id=sample().exampleStress();
      await mutate((key)=>typeof key==="string"&&key.startsWith("guest:/api/cloud"));
      return id;
    },
    examplePlants:async()=>{
      const id=await sample().examplePlants();
      await mutate((key)=>typeof key==="string"&&key.startsWith("guest:/api/cloud"));
      return id;
    },
    sampleTurn:async(project,task)=>{await team(project,task);},
    exampleTrace:async()=>{
      const records=sample().exampleTrace();
      await mutate((key) => typeof key === "string" && key.startsWith("guest:/api/cloud"));
      return records;
    },
    exampleDispatch:async()=>{
      const id=sample().exampleDispatch();
      await mutate((key) => typeof key === "string" && key.startsWith("guest:/api/cloud"));
      return id;
    },
    dispatchInput:(id)=>sample().dispatchInput(id),
    compareDispatch:async(version)=>{
      const id=sample().compareDispatch(version);
      chime(PlayCircle);
      await mutate((key) => typeof key === "string" && key.startsWith("guest:/api/cloud"));
      return id;
    },
    exampleDelivery:async()=>{
      const id=sample().exampleDelivery();
      await mutate("guest:/api/cloud");
      return id;
    },
    setExampleInstallation:async installed=>{
      sample().setExampleInstallation(installed);
    },
    setExampleTools:async tools=>{
      sample().setExampleTools(tools);
    },
    exampleNetwork:async()=>{
      const id=sample().exampleNetwork();
      await mutate("guest:/api/cloud");
      return id;
    },
    exampleReplay: async () => {
      const id = sample().exampleReplay();
      chime(PlayCircle);
      await mutate((key) => typeof key === "string" && key.startsWith("guest:"));
      return id;
    },
    exampleBenchmark: async (mode) => {
      const id = mode === "votes" ? sample().exampleVotes() : mode === "threshold" ? sample().exampleThreshold() : sample().exampleBenchmark(mode === "agreement");
      chime(PlayCircle);
      await mutate((key) => typeof key === "string" && key.startsWith("guest:"));
      return id;
    },
    read: async (url) => {
      const result=await sample().read(url);
      return url==="/api/cloud" ? {...result as object,studio:space.studio.catalog()} : result;
    },write: (body) => sample().write(body) };
  const title = groups.flatMap((g) => g.items).find((item) => item.href === page)?.label;
  const project = page === "/projects" && path.split("/")[2];
  const screen = useRef<HTMLElement>(null);
  useEffect(() => {
    setDrawer(false);
    setNotice("");
    screen.current?.scrollTo(0, 0);
  }, [hash]);
  async function team(id: string,task?:string) {
    try {
      const n = task?sample().team(id,1,task):sample().team(id);
      if (n) chime(PlayCircle);
      await mutate((key) => typeof key === "string" && key.startsWith("guest:"));
      setNotice(n ? "Simulated " + n + (n === 1 ? " task attempt." : " task attempts.") : "No pending read tasks are available to simulate.");
    } catch (e) { setNotice(e instanceof Error ? e.message : "Could not simulate work."); }
  }
  const close = () => setDrawer(false);
  const toggle = () => update({ rail: !rail });
  const menu = { directory, toggle, close, create, search: search.open };
  const simulate = (walk?: Walk) => {
    const result = sample().simulate(walk);
    chime(PlayCircle);
    void mutate("guest:/api/cloud");
    return result;
  };
  return <CloudContext.Provider value={transport}>
    <div className="fabric-shell sample-shell flex h-dvh min-h-0 overflow-hidden" data-density={compact ? "compact" : "comfortable"}
      data-motion={motion ? "default" : "reduce"}>
      <aside className={"fabric-side sample-sidebar" + (rail ? " fabric-rail" : "")} style={rail ? undefined : { width }}>
        <Menu {...menu} rail={rail} />
        {!rail && <SideResizer width={width} change={(width) => update({ width })} />}
      </aside>
      <NavigationDrawer open={drawer} onOpenChange={setDrawer} title="Sample workspace">
        <Menu {...menu} mobile rail={false} />
      </NavigationDrawer>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sample-top">
          <span className="sample-navigation"><SurfaceButton surface="icon" aria-label="Open navigation" onClick={() => setDrawer(true)}><Navigation /></SurfaceButton></span>
          <a href="#/studio" className="sample-brand">{space.id === "demo" ? "Sample workspace" : space.name}</a>
          <ChevronRight />
          <a href={"#" + page}>{title}</a>
          <span className="grow" />
          {project && <Button variant="ghost" size="sm" onClick={() => void team(project)}>Simulate team</Button>}
          <a href="#/settings" className="sample-label">Preview</a>
          <SampleNotifications space={space} update={update} />
          <SurfaceButton surface="icon" aria-label="Toggle appearance" title="Toggle appearance"
            onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}><DarkTheme /></SurfaceButton>
        </header>
        {notice && <div className="sample-notice" role="status">{notice}
          <SurfaceButton surface="icon" aria-label="Dismiss" onClick={() => setNotice("")}><Dismiss /></SurfaceButton>
        </div>}
        <main className="min-h-0 flex-1 overflow-auto" ref={screen} tabIndex={-1}>
          {page === "/studio" ? <Studio session={space.studio} key={space.id + query} start={space.seed === "research" ? "research" : space.seed === "empty" ? "blank" : "drive"} /> :
           <ViewBoundary key={hash} back={() => go("/studio")}>
            {page === "/dashboard" ? <WorkflowPreview key={path} onSimulate={simulate} workflow={space.workflow}
            history={path.startsWith("/runs/") || path.endsWith("/runs") || path.endsWith("/observed")}
            recorded={path.startsWith("/runs/") ? sample().simulation(path.split("/")[2]) : undefined}
            runs={() => sample().snapshot().runs.map((r) => ({ id: r.id, steps: r.stepCount, version: r.versionId,
              label: r.systemName + " · " + new Date(r.startedAt).toLocaleTimeString() }))}
            change={() => { void mutate("guest:/api/cloud"); }} /> :
            <div className="cloud" key={hash}>
              {page === "/projects" && <ProjectsView />}
              {page === "/systems" && <SystemsView />}
              {page === "/evaluations" && <EvaluationsView />}
              {page === "/monitor" && <Monitor />}
              {(page === "/settings" || page === "/map" || page === "/agents") &&
                <Suspense fallback={<ViewLoading />}>
                  <CatalogView source={source} page={page} view={transport.params.get("view")} directory={directory} create={create} />
                </Suspense>}
            </div>}
           </ViewBoundary>}
        </main>
      </div>
      <CreateSpace directory={directory} open={creating} close={() => setCreating(false)} />
      {search.isOpen && <SampleSearch controller={search} />}
    </div>
  </CloudContext.Provider>;
}

// A single lost global sheet can leave a hydrated workspace without its
// layout. Retry only failed same-origin build assets, once per link. Retain
// the original path and cascade position so relative fonts keep working.
function recoverPreviewStyles(){
  const retry=(node:EventTarget|null)=>{
    if(!(node instanceof HTMLLinkElement)||node.rel!=="stylesheet"||node.disabled||
        node.dataset.styleRetried||!node.isConnected||!node.href)return;
    const url=new URL(node.href);
    if(url.origin!==location.origin||!/(?:^|\/)_next\/static\/chunks\/[a-zA-Z0-9_.~-]+\.css$/.test(url.pathname))return;
    // Chromium can retain a sheet after an HTTP error with zero rules,
    // or a restricted rule list after an aborted connection.
    try{ if(node.sheet?.cssRules.length)return; } catch { /* retry once */ }
    node.dataset.styleRetried="true";
    // Force a fresh same-origin load while retaining all other attributes.
    url.searchParams.set("retry","1");
    node.href=url.href;
  };
  const failed=(e:Event)=>retry(e.target);
  const recover=()=>document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][data-precedence="next"]').forEach(retry);
  document.addEventListener("error",failed,true);
  if(document.readyState==="complete")recover();
  else window.addEventListener("load",recover,{once:true});
  return ()=>{
    document.removeEventListener("error",failed,true);
    window.removeEventListener("load",recover);
  };
}

export function PublicWorkspace(source: CatalogSource) {
  useEffect(recoverPreviewStyles,[]);
  const [spaces, setSpaces] = useState(() => [
    makeSpace("demo", "Fabric1", "support"), makeSpace("research", "Research", "research")
  ]);
  const [selected, select] = useState("demo");
  const [resetCount, remount] = useState(0);
  const space = spaces.find((entry) => entry.id === selected)!;
  const switchTo = (id: string) => {
    go("/projects");
    select(id);
  };
  const directory: Directory = {
    spaces, space, switchTo,
    update: (changes) => setSpaces((items) => items.map((s) => s.id === selected ? { ...s, settings: { ...s.settings, ...changes } } : s)),
    add: (name, seed) => {
      const next = makeSpace(crypto.randomUUID(), name, seed);
      setSpaces((items) => [...items, next]);
      switchTo(next.id);
    },
    reset: () => {
      go("/dashboard");
      setSpaces((items) => items.map((s) => s.id === selected ? makeSpace(s.id, s.name, s.seed) : s));
      remount((n) => n + 1);
    }
  };
  // Each visit gets a fresh client cache. Only the workspace's own in-memory records survive a switch.
  return <SWRConfig key={selected + ":" + resetCount} value={{ provider: () => new Map(), revalidateOnFocus: false, dedupingInterval: 0 }}>
    <Workspace source={source} directory={directory} />
  </SWRConfig>;
}
