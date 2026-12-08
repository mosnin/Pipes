import type { Metadata } from "next";
import Link from "next/link";
import { getServerApp } from "@/lib/composition/server";
import { orgGraphSource } from "@/lib/orggraph/source";
import {
  analyze,
  blastRadius,
  buildOrgGraph,
  describeNode,
  drawableLoops,
  levelView,
  scene,
  viewSpec,
  VIEWS,
  type NamedLoop,
  type OrgAnalysis,
  type ViewId
} from "@/domain/orggraph";
import { PageShell } from "@/components/layouts/archetypes";
import { PageHeader, SectionHeading, Toolbar } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { DataTable, Table, TBody, TD, TH, THead, TR } from "@/components/data/table";
import { MapControls } from "@/components/orgmap/map-controls";
import { MapLegend } from "@/components/orgmap/legend";
import { SceneSvg } from "@/components/orgmap/scene-svg";

export const metadata: Metadata = { title: "Map" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const LEVEL_LABEL: Record<number, string> = { 0: "Apps and teams", 1: "Systems", 2: "Everyone", 3: "Everyone" };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const pct = (v: number) => `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`;

export default async function MapPage({ searchParams }: Props) {
  const params = await searchParams;
  const { ctx } = await getServerApp();
  const spec = viewSpec(one(params.view) ?? "rhizome");
  const askedLevel = Number(one(params.level));
  const level = spec.levels.includes(askedLevel) ? askedLevel : spec.levels[0];

  const full = buildOrgGraph(ctx.workspaceId, await orgGraphSource().load(ctx.workspaceId));
  if (full.nodes.length === 0) {
    return (
      <PageShell>
        <PageHeader title="Map" />
        <EmptyState title="No organization graph yet" body="The map appears once the apps in this workspace are connected through Admetos." />
      </PageShell>
    );
  }

  const analysis = analyze(full, levelView(full, level));
  const askedNode = one(params.node);
  const selected = askedNode && analysis.byId.has(askedNode) ? askedNode : undefined;
  const askedLoop = one(params.loop);
  const loopName = askedLoop && analysis.loops.some((l) => l.name === askedLoop) ? askedLoop : undefined;
  const input = { analysis, full, selected, loop: loopName };
  const wide = scene(spec.id, { ...input, compact: false });
  const compact = scene(spec.id, { ...input, compact: true });
  const focus = selected ?? wide.focus;

  const query = (patch: Record<string, string | number | undefined>) => {
    const q = new URLSearchParams();
    const merged = { view: spec.id, level, node: selected, loop: loopName, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v !== undefined && v !== "") q.set(k, String(v));
    return `/map?${q.toString()}`;
  };
  const nodeHref = (id: string) => query({ node: id, loop: undefined });
  const loopHref = (name: string) => query({ loop: name, node: undefined });
  const drawable = new Set(drawableLoops(wide, analysis.loops).map((l) => l.name));

  return (
    <PageShell>
      <PageHeader title="Map" description="How the apps, teams, people and agents connect, and where the loops run." />
      <Toolbar className="mb-4">
        <MapControls
          view={spec.id}
          level={level}
          views={VIEWS.map((v) => ({ value: v.id, label: v.layout }))}
          levels={spec.levels.map((l) => ({ value: String(l), label: LEVEL_LABEL[l] }))}
          href={{
            view: Object.fromEntries(VIEWS.map((v) => [v.id, `/map?view=${v.id}`])),
            level: Object.fromEntries(spec.levels.map((l) => [String(l), query({ level: l, node: undefined, loop: undefined })]))
          }}
        />
      </Toolbar>

      <Card>
        <div className="border-b border-hairline px-4 py-3">
          <h2 id="map-question" className="t-title-3 text-ink">{spec.question}</h2>
          <p className="t-caption mt-1 text-ink-3">{spec.layout}. {spec.algorithm}.</p>
        </div>
        <figure className="m-0">
          <div className="hidden p-4 md:block">
            <SceneSvg scene={wide} href={nodeHref} label={spec.question} idPrefix="wide" />
          </div>
          <div className={spec.id === "flow" ? "overflow-x-auto p-3 md:hidden" : "p-3 md:hidden"}>
            <div style={spec.id === "flow" ? { width: compact.width } : undefined}>
              <SceneSvg scene={compact} href={nodeHref} label={spec.question} idPrefix="compact" />
            </div>
          </div>
          <figcaption className="space-y-1 border-t border-hairline px-4 py-3 t-body text-ink-2">
            {wide.summary.map((s) => (
              <p key={s}>{s}</p>
            ))}
            {loopName ? (
              <p>
                Showing loop {loopName}.{" "}
                <Link className="text-accent-text underline-offset-2 hover:underline" href={query({ loop: undefined })}>
                  Clear
                </Link>
              </p>
            ) : null}
          </figcaption>
        </figure>
        <MapLegend />
      </Card>

      {focus ? <NodeDetail analysis={analysis} id={focus} loopHref={loopHref} nodeHref={nodeHref} full={full} /> : null}

      <section className="mt-8" aria-labelledby="loops-heading">
        <SectionHeading>
          <span id="loops-heading">Loops</span>
        </SectionHeading>
        <LoopsTable loops={analysis.loops} analysis={analysis} loopHref={loopHref} selected={loopName} drawable={drawable} />
        {analysis.loopsTruncated ? <p className="t-caption mt-2 text-ink-3">Only the first loops found are listed; the search stops at a fixed count and length.</p> : null}
      </section>

      <section className="mt-8" aria-labelledby="nodes-heading">
        <SectionHeading>
          <span id="nodes-heading">Nodes</span>
        </SectionHeading>
        <NodesTable analysis={analysis} nodeHref={nodeHref} selected={selected} view={spec.id} />
      </section>
    </PageShell>
  );
}

function loopPath(a: OrgAnalysis, l: NamedLoop): string {
  return [...l.nodes, l.nodes[0]].map((id) => a.byId.get(id)?.name ?? id).join(" → ");
}

function LoopsTable({ loops, analysis, loopHref, selected, drawable }: { loops: NamedLoop[]; analysis: OrgAnalysis; loopHref: (n: string) => string; selected?: string; drawable: Set<string> }) {
  const named = (id?: string) => {
    const e = id ? analysis.edges.find((x) => x.id === id) : undefined;
    return e ? `${analysis.byId.get(e.from)?.name ?? e.from} → ${analysis.byId.get(e.to)?.name ?? e.to}` : "";
  };
  return (
    <DataTable density="compact">
      <Table>
        <THead>
          <TR>
            <TH>Loop</TH>
            <TH>Path</TH>
            <TH numeric>Delay</TH>
            <TH numeric>Weakest hop</TH>
            <TH>Cut here to break it</TH>
          </TR>
        </THead>
        <TBody>
          {loops.length === 0 ? (
            <TR>
              <TD colSpan={5} className="text-ink-3">No loops at this depth.</TD>
            </TR>
          ) : (
            loops.map((l) => (
              <TR key={l.name} selected={l.name === selected}>
                <TD className="whitespace-nowrap font-medium">
                  {drawable.has(l.name) ? (
                    <Link href={loopHref(l.name)} className="text-accent-text underline-offset-2 hover:underline" aria-label={`Show loop ${l.name} on the map`}>
                      {l.name}
                    </Link>
                  ) : (
                    l.name
                  )}
                  <span className="ml-1.5 font-normal text-ink-3">{l.polarity === "R" ? "reinforcing" : l.polarity === "B" ? "balancing" : "unsigned"}</span>
                </TD>
                <TD className="min-w-70 text-ink-2">{loopPath(analysis, l)}</TD>
                <TD numeric className="whitespace-nowrap">{l.delay > 0 ? `${l.delay} d` : "none"}</TD>
                <TD numeric className="whitespace-nowrap">{Math.round(l.strength)} / wk</TD>
                <TD className="min-w-45 text-ink-2">{named(l.breakAt)}</TD>
              </TR>
            ))
          )}
        </TBody>
      </Table>
    </DataTable>
  );
}

function NodesTable({ analysis, nodeHref, selected, view }: { analysis: OrgAnalysis; nodeHref: (id: string) => string; selected?: string; view: ViewId }) {
  const rows = [...analysis.metrics].sort((x, y) => y.pageRank - x.pageRank || x.id.localeCompare(y.id));
  const name = (id: string) => analysis.byId.get(id)?.name ?? id;
  return (
    <DataTable density="compact">
      <Table aria-label={`Nodes in the ${view} view, by PageRank`}>
        <THead>
          <TR>
            <TH>Node</TH>
            <TH>Kind</TH>
            <TH>Belongs to</TH>
            <TH numeric>PageRank</TH>
            <TH numeric>Betweenness</TH>
            <TH numeric>Core</TH>
            <TH numeric>Reaches</TH>
          </TR>
        </THead>
        <TBody>
          {rows.map((m) => {
            const n = analysis.byId.get(m.id)!;
            return (
              <TR key={m.id} selected={m.id === selected}>
                <TD className="whitespace-nowrap font-medium">
                  <Link href={nodeHref(m.id)} className="underline-offset-2 hover:underline">{n.name}</Link>
                  {m.articulation ? <span className="ml-1.5 font-normal text-caution-text">single point</span> : null}
                </TD>
                <TD className="text-ink-2">{n.kind === "data" ? "record" : n.kind}</TD>
                <TD className="whitespace-nowrap text-ink-2">{name(m.owner)}</TD>
                <TD numeric>{pct(m.pageRank)}</TD>
                <TD numeric>{pct(m.betweenness)}</TD>
                <TD numeric>{m.core}</TD>
                <TD numeric>{m.downstream}</TD>
              </TR>
            );
          })}
        </TBody>
      </Table>
    </DataTable>
  );
}

function NodeDetail({ analysis, id, loopHref, nodeHref, full }: { analysis: OrgAnalysis; id: string; loopHref: (n: string) => string; nodeHref: (id: string) => string; full: Parameters<typeof describeNode>[1] }) {
  const n = analysis.byId.get(id);
  const m = analysis.metrics[analysis.graph.index.get(id) ?? -1];
  if (!n || !m) return null;
  const loops = analysis.loops.filter((l) => l.nodes.includes(id));
  const blast = blastRadius(analysis, id);
  const byHop = new Map<number, string[]>();
  for (const b of blast) byHop.set(b.hops, [...(byHop.get(b.hops) ?? []), b.id]);
  const facts: Array<[string, string]> = [
    ["PageRank", pct(m.pageRank)],
    ["Betweenness", pct(m.betweenness)],
    ["Closeness", m.closeness.toFixed(2)],
    ["Core", String(m.core)],
    ["Wires in / out", `${m.degree.in} / ${m.degree.out}`],
    ["Plan level", m.planLevel]
  ];
  return (
    <Card className="mt-6" aria-labelledby="node-heading">
      <div className="border-b border-hairline px-4 py-3">
        <h2 id="node-heading" className="t-title-3 text-ink">{n.name}</h2>
        <p className="t-caption mt-1 text-ink-3">
          {describeNode(n, full)}
          {m.articulation ? ". Removing it splits the organization" : ""}
        </p>
        <p className="t-mono-hash mt-1 break-all text-ink-4">{n.id}</p>
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 px-4 py-4 sm:grid-cols-3 lg:grid-cols-6">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt className="t-caption text-ink-3">{k}</dt>
            <dd className="mt-0.5 t-body-read font-medium tabular-nums text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-6 border-t border-hairline px-4 py-4 md:grid-cols-2">
        <div>
          <h3 className="t-body-strong text-ink">Loops it sits in</h3>
          {loops.length === 0 ? (
            <p className="mt-2 t-body text-ink-3">None at this depth.</p>
          ) : (
            <ul className="mt-2 space-y-1.5 t-body">
              {loops.slice(0, 8).map((l) => (
                <li key={l.name}>
                  <Link href={loopHref(l.name)} className="font-medium text-accent-text underline-offset-2 hover:underline">{l.name}</Link>{" "}
                  <span className="text-ink-2">{loopPath(analysis, l)}</span>
                </li>
              ))}
              {loops.length > 8 ? <li className="text-ink-3">and {loops.length - 8} more in the loops table</li> : null}
            </ul>
          )}
        </div>
        <div>
          <h3 className="t-body-strong text-ink">
            Blast radius: {blast.length} of {analysis.nodes.length - 1}
          </h3>
          {blast.length === 0 ? (
            <p className="mt-2 t-body text-ink-3">Nothing downstream.</p>
          ) : (
            <ul className="mt-2 space-y-1.5 t-body">
              {[...byHop.entries()].slice(0, 4).map(([hops, ids]) => (
                <li key={hops}>
                  <span className="text-ink-3">{hops} {hops === 1 ? "hop" : "hops"}: </span>
                  {ids.slice(0, 6).map((x, i) => (
                    <span key={x}>
                      {i > 0 ? ", " : ""}
                      <Link href={nodeHref(x)} className="text-ink underline-offset-2 hover:underline">{analysis.byId.get(x)?.name ?? x}</Link>
                    </span>
                  ))}
                  {ids.length > 6 ? <span className="text-ink-3"> and {ids.length - 6} more</span> : null}
                </li>
              ))}
              {byHop.size > 4 ? <li className="text-ink-3">and {[...byHop.values()].slice(4).reduce((t, x) => t + x.length, 0)} further out</li> : null}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}
