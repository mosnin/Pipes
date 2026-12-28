"use client";

import { useState } from "react";
import useSWR from "swr";
import type { Overview } from "@/domain/cloud/overview";
import { findAreas, groups, platform, platformIndex, type Capability } from "@/domain/product/map";
import { useShell } from "@/components/shell/preferences";
import { SurfaceButton } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { ArrowRight } from "@/components/ui/icon";
import { useCloud } from "./data";
import { Action, CloudLink, CloudTitle, Filter, Jump, Notice, Quiet, Section } from "./ui";

const index = platformIndex();
const reference = JSON.stringify(index, null, 2);
const docs = "https://docs.admetos.si";
const home = "/map?view=product";
const route = (id: string) => home + "&area=" + encodeURIComponent(id);
type Deployment = { auth: string; storage: string; graph: boolean; appEvents: boolean; delivery: { configured: boolean; linked: boolean } };

function Details({ item, data }: { item: Capability; data: Overview }) {
  const { guest } = useCloud();
  const { operator } = useShell();
  const [copied, copy] = useState("");
  const [gateway, setGateway] = useState(false);
  const [workflow, setWorkflow] = useState(data.workflows[0]?.id ?? "");
  const { data: models } = useSWR<{ models: { id: string }[] }>(!guest && item.id === "models" ? "/api/models" : null);
  const experiments = data.studio?.experiments ?? [];
  const [study,setStudy] = useState("");
  const experiment = experiments.find(s => s.id === study)?.id ?? experiments[0]?.id;
  const candidates = item.id === "study-review" ? data.versions.filter(v => v.reviewing?.id === experiment && v.reviewing) : data.versions;
  const [system,setSystem] = useState("");
  const version = candidates.find(v => v.id === system)?.id ?? candidates[0]?.id;
  const ids: Record<string, string | undefined> = { workflow, experiment, version, model: models?.models[0]?.id,
    loop: data.loops[0]?.id, project: data.projects[0]?.id, run: data.runs[0]?.id };
  function bind(path: string) {
    const key = path.match(/\{([a-z]+)\}/)?.[1];
    return !key ? path : ids[key] ? path.replace("{" + key + "}", encodeURIComponent(ids[key])) : null;
  }
  const sample = guest && item.sample ? bind(item.sample) : null;
  const allowed = !guest && (item.id !== "operator" || operator);
  const tools = item.tools.map((tool) => (gateway ? "pipes_" : "") + tool);
  async function copyReference() {
    try {
      await navigator.clipboard.writeText(JSON.stringify({ area: item.id, purpose: item.description, boundary: item.boundary,
        tools, skills: item.skills, next: item.next, guide: docs + "/pipes/" + item.guide }));
      copy("Agent reference copied");
    } catch { copy("Copy is unavailable. Use the JSON download."); }
  }
  return <section className="product-detail" aria-label={item.title + " details"}>
    <div className="cloud-pad cloud-form">
      <div className="product-kicker"><CloudLink href={home} className="ref product-back">All areas</CloudLink>
        <small>{item.group} / <code>{item.id}</code></small></div>
      <h2>{item.title}</h2>
      <p>{item.description}</p>
      <div className="cloud-actions">
        {sample && <Jump primary href={sample}>Open sample</Jump>}
        {allowed && item.routes.map(([title, path], i) => {
          const href = bind(path);
          if (!href) return null;
          return <Jump primary={i === 0} key={path} href={href}>{title}</Jump>;
        })}
        <a className="cloud-action" target="_blank" rel="noreferrer" href={docs + "/pipes/" + item.guide}>Read guide</a>
      </div>
      {!allowed && !sample && <small>{item.id === "operator" ? "Operator access required." : "Available in the signed-in workspace."}</small>}
      {allowed && item.id === "study-review" && (experiments.length ?
        <label className="cloud-field"><span>Recorded experiment</span>
          <Select aria-label="Recorded experiment" size="sm" value={experiment} onValueChange={setStudy}
            options={experiments.map(s => ({value:s.id,label:s.id.slice(3,11)+" · "+s.trials+" cases · "+(s.confirmed ? "Confirmed":"Unconfirmed")}))} /></label>
        : <CloudLink className="ref" href="/studio?view=experiment">Record an experiment first</CloudLink>)}
      {allowed && version && item.routes.some(([, path]) => path.includes("{version}")) &&
        <label className="cloud-field"><span>System for these links</span>
          <Select aria-label="System for these links" size="sm" value={version} onValueChange={setSystem}
            options={candidates.map(v => ({value:v.id,label:v.name+" · "+v.id.slice(3,11)}))} /></label>}
      {allowed && item.routes.some(([, path]) => path.includes("{workflow}")) && (data.workflows.length ?
        <label className="cloud-field"><span>Workflow for these links</span>
          <Select aria-label="Workflow for these links" size="sm" value={workflow} onValueChange={setWorkflow}
            options={data.workflows.map((w) => ({ value: w.id, label: w.name }))} /></label>
        : <CloudLink className="ref" href="/dashboard">Create a workflow to use these links</CloudLink>)}
    </div>
    <Section title="Operating rules"><Quiet>{item.boundary}</Quiet></Section>
    {(item.tools.length > 0 || item.skills.length > 0) && <Section title="Agent access" actions={<Action onClick={copyReference}>Copy reference</Action>}>
      <div className="cloud-pad cloud-form">
        {!!tools.length && <>
          <div className="cloud-actions"><h3>{tools.length} MCP {tools.length === 1 ? "tool" : "tools"}</h3>
            <div className="cloud-modes" role="group" aria-label="Tool naming">
              <SurfaceButton type="button" aria-pressed={!gateway} onClick={() => { setGateway(false); copy(""); }}>Direct</SurfaceButton>
              <SurfaceButton type="button" aria-pressed={gateway} onClick={() => { setGateway(true); copy(""); }}>Admetos</SurfaceButton>
            </div>
          </div>
          <div className="product-tools">{tools.map((t) => <code key={t}>{t}</code>)}</div>
          <small>Available tools depend on the installation, policy and grant. Check discovery before calling.</small>
        </>}
        {!!item.skills.length && <><h3>Skills</h3><div className="product-links">
          {item.skills.map((name) => <a key={name} className="ref" href={docs + "/skills/" + name + "/SKILL.md"} target="_blank" rel="noreferrer">{name}</a>)}
        </div></>}
        <Notice role="status">{copied}</Notice>
      </div>
    </Section>}
    <Section title="Related areas">
      {item.next.map((id) => <CloudLink href={route(id)} className="product-next" key={id}>
        {platform.find((a) => a.id === id)!.title}<ArrowRight />
      </CloudLink>)}
    </Section>
  </section>;
}

export function ProductMap({ data }: { data: Overview }) {
  const { params, guest } = useCloud();
  const [text, filter] = useState("");
  const [group, choose] = useState("");
  const [sample, sampleOnly] = useState(false);
  const { data: health, error } = useSWR<Deployment>(guest ? null : "/api/cloud/health", { shouldRetryOnError: false });
  const visible = findAreas(text, true).filter((item) => (!group || item.group === group) && (!sample || item.sample));
  const sections = [...new Set(visible.map((item) => item.group))];
  const requested = params.get("area");
  const selected = text.trim() ? visible[0] : visible.find((item) => item.id === requested) ?? visible[0];
  const reset = () => { choose(""); filter(""); sampleOnly(false); };
  const deployment = health ? [health.auth, health.storage, health.graph ? "Neo4j configured" : "Local graph",
    health.appEvents && health.delivery.linked && health.delivery.configured ? "Event delivery configured" : "Event delivery not connected"].join(" / ")
    : error ? "Deployment status unavailable" : "Checking deployment";
  return <>
    <CloudTitle title="Product map" subline={platform.length + " areas / " + index.tools + " MCP tools / " + index.skills + " skills"}>
      <Jump href="/map?view=product&panel=installation">Installation coverage</Jump>
      <Jump href="/map">Graph of work</Jump>
      <a download="fabric1-product-map.json" className="cloud-action" href={"data:application/json;charset=utf-8," + encodeURIComponent(reference)}>Export JSON</a>
    </CloudTitle>
    <div className="cloud-bar product-find">
      <Filter label="Find an area, tool or skill" value={text} change={filter} />
      <div className="cloud-actions">
        {guest && <Action aria-pressed={sample} onClick={() => sampleOnly(!sample)}>{sample ? "Show all" : "In this sample"}</Action>}
        <label className="cloud-field"><Select size="sm" aria-label="Filter areas" value={group} onValueChange={choose} options={[
          { value: "", label: "All areas" }, ...groups.map((g) => ({ value: g, label: g }))]} /></label>
      </div>
    </div>
    <div className="cloud-bar"><small>{guest ? "Interactive sample / Local data / No external operations" : deployment}</small>
      {!guest && <CloudLink className="ref" href="/monitor?tab=delivery">Check delivery</CloudLink>}</div>
    {visible.length ? <div className="product-map" data-focused={!!requested && requested === selected.id}>
      <nav aria-label="Product areas">
        {sections.map((name) => {
          const entries = visible.filter((item) => item.group === name);
          return entries.length ? <section key={name}>
            <h2>{name}<small>{entries.length}</small></h2>
            {entries.map((item) => <CloudLink key={item.id} href={route(item.id)} aria-current={item.id === selected.id ? "page" : undefined}
              onClick={reset}><span>{item.title}</span>
              {guest ? item.sample ? <small>Sample</small> : null : !!item.tools.length && <small>{item.tools.length} {item.tools.length === 1 ? "tool" : "tools"}</small>}
            </CloudLink>)}
          </section> : null;
        })}
      </nav>
      <Details key={selected.id} item={selected} data={data} />
    </div> : <Quiet>No areas match these filters. <Action onClick={reset}>Clear filters</Action></Quiet>}
  </>;
}
