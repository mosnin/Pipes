"use client";

import { WorkTrace } from "./lineage/view";
import { OrganizationLinks } from "./directory";
import type {AssignmentBook} from "../../../integrations/fabric1/assignment.mjs";
import {Installation} from "./installation/view";
import { ProductMap } from "./product-map";
import { Select } from "@/components/ui/select";
import { SurfaceButton } from "@/components/ui/button";
import { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { workGraph, type WorkGraph, type WorkObject } from "@/domain/cloud/topology";
import { callApi } from "@/components/runs/run-format";
import { ArrowLeft, ArrowRight } from "@/components/ui/icon";
import { useCloud, useRecord } from "./data";
import { Action, CloudLink, CloudTitle, Filter, Jump, Loading, Notice, Quiet, Section, short, State, time } from "./ui";

type Projection = { enabled: boolean; result?: { keys: string[]; at: number } | null };

function Neighbor({ node, relation, inbound, choose }: {
  node: WorkObject; relation: string; inbound: boolean; choose: (key: string) => void;
}) {
  return <SurfaceButton type="button" surface="neighbor" onClick={() => choose(node.key)}>
    {inbound ? <ArrowLeft /> : <ArrowRight />}
    <span className="min-w-0 flex-1">
      <small className="block">{node.kind} / {short(node.ref)}</small>
      <span className="block truncate">{node.title}</span>
    </span>
    <span className="text-xs text-muted-foreground">{relation}</span>
  </SurfaceButton>;
}

function EvidenceSummary({node}:{node:WorkObject}) {
  const {study,evidence}=node;
  if(!evidence && !study) return null;
  return <Section title="Experiment evidence">
    <div className="cloud-pad cloud-form">
      {evidence && <>
        <p>{evidence.studies} recorded · {evidence.confirmed} confirmed · {evidence.trials} runs</p>
        {evidence.known>0 && <p>{evidence.distinct} distinct {evidence.distinct===1?"condition":"conditions"} in {evidence.reserved} reserved {evidence.reserved===1?"case":"cases"} · {evidence.reused} reused · {evidence.seenInDesign} also used for design</p>}
        {evidence.known<evidence.studies && <p className="quiet">Condition history is missing for {evidence.studies-evidence.known} experiments.</p>}
      </>}
      {study && <>
        <p>{study.candidates} designs · {study.trials} runs · {study.selected ? "Candidate "+study.selected : "Baseline"} · {time(study.created)}</p>
        {study.coverage ? <p>{study.coverage.design} design {study.coverage.design===1?"case":"cases"} · {study.coverage.reserved} reserved · {study.coverage.reused} reused · {study.coverage.seenInDesign} also used for design</p> :
          <p className="quiet">This experiment predates condition tracking.</p>}
        {study.coverage?.traces && <p>Across scenarios on this version, {study.coverage.traces.reused} reserved traces repeated and {study.coverage.traces.seenInDesign} also appear in design.</p>}
        {study.choice && <p className="quiet">The selected design links to a saved version when its content matches exactly.</p>}
      </>}
      <p className="quiet">Counts compare the same version and scenario across the visible history. Reuse can limit how much independent evidence a test provides.</p>
    </div>
  </Section>;
}

function Focus({ node, graph, choose, canSync }: {
  node: WorkObject; graph: WorkGraph; choose: (key: string) => void; canSync: boolean;
}) {
  const { guest } = useCloud();
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const { data, error: providerError, mutate } = useSWR<Projection>(guest ? null : "/api/cloud/graph?focus=" + encodeURIComponent(node.key), { shouldRetryOnError: false });
  const sync = async () => {
    setBusy(true);
    setError("");
    const result = await callApi<{ at: number }>("/api/cloud/graph", { method: "POST", body: {} });
    if (result.ok) {
      setConfirm(false);
      await mutate().catch(() => undefined);
    } else setError(result.message);
    setBusy(false);
  };
  const lookup = new Map(graph.nodes.map((n) => [n.key, n]));
  const inbound = graph.links.filter((e) => e.to === node.key);
  const outbound = graph.links.filter((e) => e.from === node.key);
  const adjacent = new Set([...inbound.map((e) => e.from), ...outbound.map((e) => e.to)]);
  const direct = [...adjacent];
  const via = graph.links.flatMap((e) => {
    const key = adjacent.has(e.from) ? e.to : adjacent.has(e.to) ? e.from : null;
    return key && key !== node.key && !adjacent.has(key) ? [key] : [];
  });
  const next = [...new Set(via)].map((key) => lookup.get(key)!);
  const matches = data?.result?.keys.filter((key) => adjacent.has(key));
  return <div>
    <div className="cloud-head">
      <div className="min-w-0 flex-1">
        <small>{node.kind} / <code>{short(node.ref)}</code></small>
        <h2 className="mt-1 text-base font-medium">{node.title}</h2>
        {node.state && <State value={node.state} />}
      </div>
      <div className="cloud-actions">
        <Jump href={"/map?view=trace&focus="+encodeURIComponent(node.key)}>Trace dependencies</Jump>
        <Jump primary href={node.href}>Open {node.kind}</Jump>
      </div>
    </div>
    <EvidenceSummary node={node} />
    {node.kind === "workflow" && !guest && <div className="cloud-bar">
      <CloudLink className="ref" href={node.href + "/architecture"}>System graph</CloudLink>
      <CloudLink className="ref" href={node.href + "/observed"}>Observed and replay</CloudLink>
      <CloudLink className="ref" href={"/monitor?workflow=" + encodeURIComponent(node.ref)}>Traces</CloudLink>
      <CloudLink className="ref" href={"/systems?workflow=" + encodeURIComponent(node.ref)}>Use in a system</CloudLink>
    </div>}
    <Section title={"Incoming connections (" + inbound.length + ")"}>
      {inbound.map((link,i) => <Neighbor key={i+link.from} node={lookup.get(link.from)!} relation={link.relation} inbound choose={choose} />)}
      {!inbound.length && <Quiet>No incoming links in this window.</Quiet>}
    </Section>
    <Section title={"Outgoing connections (" + outbound.length + ")"}>
      {outbound.map((link,i) => <Neighbor key={i+link.to} node={lookup.get(link.to)!} relation={link.relation} inbound={false} choose={choose} />)}
      {!outbound.length && <Quiet>No outgoing links in this window.</Quiet>}
    </Section>
    {!!next.length && <Section title={"Two steps away (" + next.length + ")"}>
      {next.map((n) => <Neighbor key={n.key} node={n} relation="Indirect" inbound={false} choose={choose} />)}
    </Section>}
    {!guest && <OrganizationLinks focus={node.key} />}
    {!guest && <Section title="Neo4j projection">
      <div className="cloud-pad cloud-form">
        <p className="quiet">{providerError ? "The projection is unavailable. Showing workspace records." :
          !data ? "Checking projection…" : !data.enabled ? "Optional. This workspace uses its local graph index." :
            matches && data.result ? matches.length + " of " + direct.length + " neighbors verified at " + time(data.result.at) : "The projection needs a refresh for this set of records."}</p>
        {canSync && data?.enabled && (confirm ? <>
          <p>Replace this workspace’s projection with {graph.nodes.length} pseudonymous object IDs and {graph.links.length} typed links. Content and account names stay in Fabric1.</p>
          <div className="cloud-actions"><Action onClick={() => setConfirm(false)}>Cancel</Action>
            <Action primary onClick={sync} disabled={busy}>{busy ? "Updating…" : "Confirm sync"}</Action></div>
        </> : <div><Action onClick={() => setConfirm(true)}>Sync to Neo4j</Action></div>)}
        <Notice>{error}</Notice>
      </div>
    </Section>}
  </div>;
}

export function WorkMap({book}:{book:AssignmentBook}) {
  const { params, guest } = useCloud();
  const { data, error, mutate } = useRecord("overview");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [selection, setSelection] = useState(params.get("focus") ?? "");
  const list=useRef<HTMLElement>(null);
  const [trail, setTrail] = useState<string[]>([]);
  const graph = useMemo(() => data ? workGraph(data) : { nodes: [], links: [] }, [data]);
  useEffect(()=>{
    const nav=list.current;
    const active=nav?.querySelector('button[aria-pressed="true"]');
    if(!nav || !active) return;
    const viewport=nav.getBoundingClientRect(),item=active.getBoundingClientRect();
    if(item.top<viewport.top || item.bottom>viewport.bottom)
      nav.scrollTop+=item.top-viewport.top-(viewport.height-item.height)/2;
  },[selection,graph,kind,query]);
  if (!data) return <Loading error={error} retry={mutate} />;
  if(params.get("view")==="product"&&params.get("panel")==="installation")return <Installation book={book}/>;
  if (params.get("view") === "product") return <ProductMap data={data} />;
  if (params.get("view") === "trace") return <WorkTrace key={params.toString()} graph={graph} data={data} />;
  const visible = graph.nodes.filter((n) => (!kind || n.kind === kind) && (n.title + " " + n.key).toLowerCase().includes(query.toLowerCase()));
  const selected = visible.find((n) => n.key === selection) ?? visible[0];
  const choose = (key: string) => {
    if (selected && key !== selected.key) setTrail((ids) => [...ids, selected.key].slice(-30));
    setQuery(""); setKind(""); setSelection(key);
  };
  return <>
    <CloudTitle title="Graph of work" subline={graph.nodes.length + " objects / " + graph.links.length + " links in the current workspace window"}>
      {guest&&<Jump href="/map?view=trace&example=dispatch">Delivery example</Jump>}
      <Jump href="/map?view=product">Product map</Jump><Jump href="/systems">Systems</Jump><Jump href="/monitor">Monitoring</Jump>
    </CloudTitle>
    <div className="cloud-bar">
      <Filter label="Find by name or ID" value={query} change={setQuery} />
      <div className="cloud-actions">
        {trail.length > 0 && <Action onClick={() => { setQuery(""); setKind(""); setSelection(trail.at(-1)!); setTrail(trail.slice(0, -1)); }}>Back one link</Action>}
        <label className="cloud-field"><Select size="sm" aria-label="Object type" value={kind} onValueChange={(choice) => setKind(choice)}
        options={[{ value: "", label: "All objects" }, ...["assembly", "experiment", "workflow", "system", "project", "run", "evaluation", "benchmark", "loop"].map((value) => ({ value, label: value + " (" + graph.nodes.filter((n) => n.kind === value).length + ")" }))]} /></label>
      </div>
    </div>
    {data.studio?.more && <Quiet>The graph includes only recent versions and experiments. Earlier evidence may change the counts.</Quiet>}
    {selection && !kind && !query && !graph.nodes.some(n=>n.key===selection) &&
      <Notice>The requested record is outside this graph window. Showing available objects.</Notice>}
    {selected ? <div className="work-map">
      <nav ref={list} aria-label="Workspace graph objects">
        {visible.map((node) => <SurfaceButton key={node.key} aria-pressed={selected.key === node.key} onClick={() => setSelection(node.key)}>
          <span className="block truncate">{node.title}</span>
          <small>{node.kind} / <code>{short(node.ref)}</code></small>
        </SurfaceButton>)}
      </nav>
      <Focus key={selected.key} graph={graph} node={selected} choose={choose} canSync={["Owner", "Admin"].includes(data.workspace.role)} />
    </div> : <Quiet>{graph.nodes.length ? "No matching objects." : "Create a workflow or save a system to start the graph."}</Quiet>}
  </>;
}
