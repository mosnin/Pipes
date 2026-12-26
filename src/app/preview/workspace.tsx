"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { SWRConfig, useSWRConfig } from "swr";
import { Mark } from "@/components/brand/logo";
import { NAV_GROUPS } from "@/components/shell/nav-config";
import { NavigationDrawer } from "@/components/ui/dialog";
import { ChevronRight, DarkTheme, Dismiss, Navigation, PanelLeft } from "@/components/ui/icon";
import { Button, SurfaceButton } from "@/components/ui/button";
import { CloudContext, useCloud, type Transport } from "@/components/cloud/data";
import { ProjectsView } from "@/components/cloud/projects";
import { SystemsView } from "@/components/cloud/systems";
import { Agents } from "@/components/cloud/agents";
import { WorkMap } from "@/components/cloud/work-map";
import { EvaluationsView } from "@/components/cloud/evaluations";
import { Monitor } from "@/components/cloud/monitor";
import { Action, CloudTitle, Jump, Modes, Section } from "@/components/cloud/ui";
import { WorkflowPreview } from "./workflow-preview";
import { createSample } from "./sample";

type Skills = { name: string; description: string }[];
const paths = ["/dashboard", "/projects", "/map", "/systems", "/agents", "/evaluations", "/monitor", "/settings"];
const groups = NAV_GROUPS.filter((g) => !g.adminOnly).map((g) => ({
  label: g.label, items: g.items.filter(({ href }) => paths.includes(href))
}));
const current = () => location.hash.slice(1) || "/dashboard";
const subscribe = (changed: () => void) => {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
};
const go = (href: string) => { window.location.hash = href; };
const serverRoute = () => "/dashboard";

function Menu({ rail, close, mobile = false, toggle }: {
  rail: boolean; close: () => void; mobile?: boolean; toggle: () => void;
}) {
  const { route } = useCloud();
  return <>
    <div className="fabric-sidehead">
      <a className="fabric-workspace" href="#/dashboard" aria-label="Fabric1 sample" onClick={close}>
        <Mark size={19} />{!rail && <span>Fabric1</span>}
      </a>
      <SurfaceButton surface="icon" onClick={mobile ? close : toggle}
        title={mobile ? "Close navigation" : rail ? "Expand sidebar" : "Collapse sidebar"}
        aria-label={mobile ? "Close navigation" : rail ? "Expand sidebar" : "Collapse sidebar"}>
        {mobile ? <Dismiss /> : <PanelLeft />}
      </SurfaceButton>
    </div>
    <nav className="fabric-sections" aria-label="Sample workspace">
      {groups.map((group, i) => <div key={i} className="sample-group">
        {group.label && !rail && <div className="fabric-group">{group.label}</div>}
        {group.items.map(({ href, label, icon: Icon }) => <a href={"#" + href} key={href} title={label} aria-label={label}
          aria-current={route.startsWith(href) ? "page" : undefined} className="fabric-row" onClick={close}>
          <Icon />{!rail && <span>{label}</span>}
        </a>)}
      </div>)}
    </nav>
    {!rail && <div className="fabric-sidefoot sample-note">Changes stay in this tab.</div>}
  </>;
}

function Workspace({ skills }: { skills: Skills }) {
  const { mutate } = useSWRConfig();
  const { resolvedTheme, setTheme } = useTheme();
  const [compact, setCompact] = useState(true);
  const [rail, setRail] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [notice, setNotice] = useState("");
  const source = useRef<ReturnType<typeof createSample> | null>(null);
  const sample = () => source.current ??= createSample();
  const hash = useSyncExternalStore(subscribe, current, serverRoute);
  const [path, query] = hash.split("?");
  const page = paths.find((href) => path === href || (href === "/projects" && path.startsWith("/projects/"))) ?? "/dashboard";
  const route = page === "/dashboard" ? page : path;
  const transport: Transport = { actor: "guest", guest: true, route, params: new URLSearchParams(query), go,
    exampleBenchmark: async () => {
      const id = sample().exampleBenchmark();
      await mutate((key) => typeof key === "string" && key.startsWith("guest:"));
      return id;
    },
    read: (url) => sample().read(url), write: (body) => sample().write(body) };
  const title = groups.flatMap((g) => g.items).find((item) => item.href === page)?.label;
  const project = page === "/projects" && path.split("/")[2];
  const screen = useRef<HTMLElement>(null);
  useEffect(() => {
    setDrawer(false);
    setNotice("");
    screen.current?.scrollTo(0, 0);
  }, [hash]);
  async function team(id: string) {
    try {
      const n = sample().team(id);
      await mutate((key) => typeof key === "string" && key.startsWith("guest:"));
      setNotice(n ? "Simulated " + n + (n === 1 ? " task." : " tasks.") : "No pending read tasks are available to simulate.");
    } catch (e) { setNotice(e instanceof Error ? e.message : "Could not simulate work."); }
  }
  const close = () => setDrawer(false);
  const toggle = () => setRail(!rail);
  const desk = <Menu rail={rail} toggle={toggle} close={close} />;
  return <CloudContext.Provider value={transport}>
    <div className="fabric-shell sample-shell flex h-dvh min-h-0 overflow-hidden" data-density={compact ? "compact" : "comfortable"}>
      <aside className={"fabric-side sample-sidebar" + (rail ? " fabric-rail" : "")}>{desk}</aside>
      <NavigationDrawer open={drawer} onOpenChange={setDrawer} title="Sample workspace">
        <Menu mobile rail={false} toggle={toggle} close={close} />
      </NavigationDrawer>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sample-top">
          <span className="sample-navigation"><SurfaceButton surface="icon" aria-label="Open navigation" onClick={() => setDrawer(true)}><Navigation /></SurfaceButton></span>
          <a href="#/dashboard" className="sample-brand">Sample workspace</a>
          <ChevronRight />
          <a href={"#" + page}>{title}</a>
          <span className="grow" />
          {project && <Button variant="ghost" size="sm" onClick={() => void team(project)}>Simulate team</Button>}
          <a href="#/settings" className="sample-label">Preview</a>
          <SurfaceButton surface="icon" aria-label="Toggle appearance" title="Toggle appearance"
            onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}><DarkTheme /></SurfaceButton>
        </header>
        {notice && <div className="sample-notice" role="status">{notice}
          <SurfaceButton surface="icon" aria-label="Dismiss" onClick={() => setNotice("")}><Dismiss /></SurfaceButton>
        </div>}
        <main className="min-h-0 flex-1 overflow-auto" ref={screen} tabIndex={-1}>
          {page === "/dashboard" ? <WorkflowPreview key={path} simulated={path.startsWith("/runs/") || path.endsWith("/runs") || path.endsWith("/observed")} /> :
            <div className="cloud" key={hash}>
              {page === "/projects" && <ProjectsView />}
              {page === "/map" && <WorkMap />}
              {page === "/systems" && <SystemsView />}
              {page === "/agents" && <Agents skills={skills} />}
              {page === "/evaluations" && <EvaluationsView />}
              {page === "/monitor" && <Monitor />}
              {page === "/settings" && <>
                <CloudTitle title="Sample workspace" subline="Edits are local to this page and reset on reload." />
                <Section title="Appearance">
                  <div className="cloud-pad cloud-form">
                    <Modes label="Theme" value={resolvedTheme === "light" ? "light" : "dark"}
                      choices={[[ "dark", "Dark" ], [ "light", "Light" ]]} onSelect={setTheme} />
                    <Modes label="Density" value={compact ? "compact" : "comfortable"}
                      choices={[[ "compact", "Compact" ], [ "comfortable", "Comfortable" ]]} onSelect={(v) => setCompact(v === "compact")} />
                  </div>
                </Section>
                <Section title="Try the workflow">
                  <div className="cloud-pad cloud-form">
                    <p>Start with the sample project or create a system. Run a paired simulation, review the evidence, publish a version and start a project.</p>
                    <p>Use Simulate team inside a project to generate sample receipts. You decide approvals and handle external actions. This preview never contacts a model or writes to Admetos.</p>
                    <div className="cloud-actions"><Jump primary href="/projects">Projects</Jump><Jump href="/systems?new=1">New system</Jump></div>
                  </div>
                </Section>
                <Section title="Reset sample">
                  <div className="cloud-pad"><Action onClick={() => { window.location.hash = "/dashboard"; window.location.reload(); }}>Discard sample changes</Action></div>
                </Section>
              </>}
            </div>}
        </main>
      </div>
    </div>
  </CloudContext.Provider>;
}

export function PublicWorkspace({ skills }: { skills: Skills }) {
  return <SWRConfig value={{ provider: () => new Map(), revalidateOnFocus: false, dedupingInterval: 0 }}>
    <Workspace skills={skills} />
  </SWRConfig>;
}
