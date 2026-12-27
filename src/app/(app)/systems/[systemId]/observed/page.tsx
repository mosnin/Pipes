import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { getServerApp } from "@/lib/composition/server";
import { createWorkflowServices } from "@/domain/workflow";
import { ensureSystemInWorkspace } from "@/lib/api/workflow";
import { RunError } from "@/domain/runs/engine";
import { formatMicros, type VersionReplay } from "@/domain/observed/replay";
import type { ObservedMap } from "@/domain/observed/map";
import type { GraphLayer } from "@/domain/observed/graph";
import type { ReplaySummary, StoredReplay } from "@/domain/observed/service";
import { PageShell } from "@/components/layouts/archetypes";
import { PageHeader, SectionHeading } from "@/components/ui/page-header";
import { Banner } from "@/components/ui/banner";
import { Card } from "@/components/ui/card";
import { StatCell, StatStrip } from "@/components/data/stat-strip";
import { DataTable, Table, TBody, TD, TH, THead, TR } from "@/components/data/table";
import { ReplayButton } from "@/components/observed/replay-button";

export const metadata: Metadata = { title: "Observed" };

type Props = {
  params: Promise<{ systemId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const LINK = "text-accent-text underline-offset-2 hover:underline";
const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const VERDICT: Record<ReplaySummary["comparison"]["verdict"], { word: string; tone?: string }> = {
  improved: { word: "Improved", tone: "text-positive-text" },
  unchanged: { word: "No change" },
  regressed: { word: "Worse", tone: "text-critical-text" },
  no_history: { word: "No history" }
};

function gradeWord(grade: ReplaySummary["grade"]): string {
  if (grade.state === "ungraded") return "Ungraded";
  return grade.verdict === "pass" ? "Passed" : grade.verdict === "fail" ? "Failed" : "Held";
}

export default async function ObservedPage({ params, searchParams }: Props) {
  const { systemId } = await params;
  const asked = one((await searchParams).replay);
  const { ctx, repositories } = await getServerApp();
  try {
    await ensureSystemInWorkspace(repositories, ctx, systemId);
  } catch {
    notFound();
  }
  const workflow = createWorkflowServices(repositories);
  const view = await workflow.observed.map(ctx, systemId);
  const replays = await workflow.observed.listReplays(ctx, systemId);
  let selected: StoredReplay | undefined;
  if (asked) {
    try {
      const r = await workflow.observed.getReplay(ctx, asked);
      if (r.systemId === systemId) selected = r;
    } catch (error) {
      if (!(error instanceof RunError)) throw error;
    }
  }
  const { map } = view;
  const titleOf = new Map(map.steps.map((s) => [s.nodeId, s.title]));
  const base = `/systems/${encodeURIComponent(systemId)}`;

  return (
    <PageShell>
      <PageHeader
        title="Observed"
        description="The design beside what its runs did."
        actions={<ReplayButton systemId={systemId} />}
      />

      <StatStrip>
        <StatCell label="Steps seen" value={`${map.coverage.steps.seen} of ${map.coverage.steps.designed}`} />
        <StatCell label="Routes taken" value={`${map.coverage.routes.taken} of ${map.coverage.routes.designed}`} />
        <StatCell label="Not in the design" value={map.undesigned.length + map.retiredSteps.length} />
        <StatCell label="Runs read" value={map.runsRead} href={`${base}/runs`} />
      </StatStrip>

      <div className="mt-4 space-y-3">
        {map.runsRead === 0 ? <Banner title="No runs yet">This shows the design only until a run starts.</Banner> : null}
        {map.runsTotal > map.runsRead ? <p className="t-caption text-ink-3">Read the newest {map.runsRead} of {map.runsTotal} runs.</p> : null}
        <GraphNote graph={view.graph} />
      </div>

      {selected ? <ReplayDetail replay={selected} close={`${base}/observed`} /> : null}

      <section className="mt-8" aria-labelledby="steps-heading">
        <SectionHeading>
          <span id="steps-heading">Steps</span>
        </SectionHeading>
        <DataTable density="compact">
          <Table>
            <THead>
              <TR>
                <TH>Step</TH>
                <TH numeric>Visits</TH>
                <TH numeric>Runs</TH>
                <TH numeric>Failed here</TH>
              </TR>
            </THead>
            <TBody>
              {map.steps.map((s) => {
                const unseen = map.unseenSteps.includes(s.nodeId);
                return (
                  <TR key={s.nodeId}>
                    <TD className="min-w-45 font-medium">
                      {s.title}
                      {unseen ? <span className="ml-1.5 font-normal text-caution-text">never seen</span> : null}
                    </TD>
                    <TD numeric>{s.visits}</TD>
                    <TD numeric>{s.runs}</TD>
                    <TD numeric className={s.failedHere ? "text-critical-text" : undefined}>{s.failedHere}</TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </DataTable>
      </section>

      <section className="mt-8" aria-labelledby="routes-heading">
        <SectionHeading>
          <span id="routes-heading">Routes</span>
        </SectionHeading>
        <DataTable density="compact">
          <Table>
            <THead>
              <TR>
                <TH>From</TH>
                <TH>To</TH>
                <TH numeric>Taken</TH>
              </TR>
            </THead>
            <TBody>
              {map.routes.length === 0 ? (
                <TR>
                  <TD colSpan={3} className="text-ink-3">The design has no routes.</TD>
                </TR>
              ) : (
                map.routes.map((r) => {
                  const unseen = map.unseenRoutes.includes(r.pipeId);
                  return (
                    <TR key={r.pipeId}>
                      <TD className="min-w-35">{titleOf.get(r.fromNodeId) ?? r.fromNodeId}</TD>
                      <TD className="min-w-35">
                        {titleOf.get(r.toNodeId) ?? r.toNodeId}
                        {r.label ? <span className="ml-1.5 text-ink-3">{r.label}</span> : null}
                        {unseen ? <span className="ml-1.5 text-caution-text">never taken</span> : null}
                      </TD>
                      <TD numeric>{r.volume}</TD>
                    </TR>
                  );
                })
              )}
            </TBody>
          </Table>
        </DataTable>
      </section>

      {map.undesigned.length + map.retiredSteps.length > 0 ? (
        <section className="mt-8" aria-labelledby="undesigned-heading">
          <SectionHeading>
            <span id="undesigned-heading">Not in the design</span>
          </SectionHeading>
          <DataTable density="compact">
            <Table>
              <THead>
                <TR>
                  <TH>What runs did</TH>
                  <TH>Why</TH>
                  <TH numeric>Times</TH>
                </TR>
              </THead>
              <TBody>
                {map.undesigned.map((u) => (
                  <TR key={`${u.fromNodeId}>${u.toNodeId}`}>
                    <TD className="min-w-40">{u.fromTitle} to {u.toTitle}</TD>
                    <TD className="whitespace-nowrap text-ink-2">{u.reason === "sent_back" ? "Sent back" : "No such route now"}</TD>
                    <TD numeric>{u.volume}</TD>
                  </TR>
                ))}
                {map.retiredSteps.map((s) => (
                  <TR key={s.nodeId}>
                    <TD className="min-w-40">{s.title}</TD>
                    <TD className="whitespace-nowrap text-ink-2">Step removed</TD>
                    <TD numeric>{s.visits}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </DataTable>
        </section>
      ) : null}

      <section className="mt-8" aria-labelledby="replays-heading">
        <SectionHeading>
          <span id="replays-heading">Replays</span>
        </SectionHeading>
        <DataTable density="compact">
          <Table>
            <THead>
              <TR>
                <TH>Replayed</TH>
                <TH>Result</TH>
                <TH>Against</TH>
                <TH numeric>Runs</TH>
                <TH>Gate</TH>
                <TH>Date</TH>
              </TR>
            </THead>
            <TBody>
              {replays.length === 0 ? (
                <TR>
                  <TD colSpan={6} className="text-ink-3">No replays yet.</TD>
                </TR>
              ) : (
                replays.map((r) => (
                  <TR key={r.id} selected={r.id === selected?.id}>
                    <TD className="min-w-40 font-medium">
                      <Link href={`${base}/observed?replay=${encodeURIComponent(r.id)}`} className={LINK} scroll={false}>
                        {r.candidate.label}
                      </Link>
                    </TD>
                    <TD className={cn("whitespace-nowrap", VERDICT[r.comparison.verdict].tone ?? "text-ink-2")}>{VERDICT[r.comparison.verdict].word}</TD>
                    <TD className="min-w-30 text-ink-2">{r.baseline.label}</TD>
                    <TD numeric>{r.history.runs}</TD>
                    <TD className="whitespace-nowrap text-ink-2">{r.practice ? (r.releasable ? "Paired / passed" : "Paired / hold") : gradeWord(r.grade)}</TD>
                    <TD className="whitespace-nowrap text-ink-3">{date(r.createdAt)}</TD>
                  </TR>
                ))
              )}
            </TBody>
          </Table>
        </DataTable>
      </section>
    </PageShell>
  );
}

function GraphNote({ graph }: { graph: GraphLayer }): ReactNode {
  if (graph.state === "off") return <p className="t-caption text-ink-3">Only this workflow&apos;s own runs. Connect Admetos to see the other apps it touches.</p>;
  if (graph.state === "unavailable") return <Banner role="caution" title="Other apps are not shown">{graph.reason}</Banner>;
  if (graph.links.length === 0) return <p className="t-caption text-ink-3">No other app has recorded anything about this workflow.</p>;
  return (
    <section aria-labelledby="graph-heading" className="pt-4">
      <SectionHeading>
        <span id="graph-heading">Other apps</span>
      </SectionHeading>
      <DataTable density="compact">
        <Table>
          <THead>
            <TR>
              <TH>Record</TH>
              <TH>App</TH>
              <TH>How it joins</TH>
            </TR>
          </THead>
          <TBody>
            {graph.links.map((l) => (
              <TR key={`${l.urn}|${l.rel}|${l.direction}`}>
                <TD className="min-w-45">{l.title ?? l.is ?? l.urn}</TD>
                <TD className="whitespace-nowrap text-ink-2">{l.app}</TD>
                <TD className="whitespace-nowrap text-ink-2">{l.rel.replaceAll("_", " ")}{l.depth > 1 ? ", two hops" : ""}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </DataTable>
      {graph.truncated ? <p className="t-caption mt-2 text-ink-3">The Graph cut this list short.</p> : null}
    </section>
  );
}

function ReplayDetail({ replay, close }: { replay: StoredReplay; close: string }): ReactNode {
  const { baseline, candidate } = replay.results;
  const verdict = VERDICT[replay.comparison.verdict];
  const costShown = baseline.costDeclared || candidate.costDeclared;
  const row = (label: string, pick: (v: VersionReplay) => string | number) => (
    <TR key={label}>
      <TD className="font-medium">{label}</TD>
      <TD numeric>{pick(baseline)}</TD>
      <TD numeric>{pick(candidate)}</TD>
    </TR>
  );
  return (
    <Card className="mt-6">
      <div className="flex flex-col gap-1 border-b border-hairline px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between">
        <h2 className="t-title-3 text-ink">
          {replay.candidate.label} against {replay.baseline.label.toLowerCase()}
        </h2>
        <Link href={close} className={cn("t-caption", LINK)} scroll={false}>
          Close
        </Link>
      </div>
      <div className="space-y-1 px-4 py-3 t-body text-ink-2">
        <p>
          <span className={verdict.tone ?? "text-ink"}>{verdict.word}</span> over {replay.history.runs} recorded {replay.history.runs === 1 ? "run" : "runs"}
          {replay.history.from && replay.history.to ? `, ${date(replay.history.from)} to ${date(replay.history.to)}` : ""}.
        </p>
        {replay.comparison.reasons.map((r) => (
          <p key={r}>{r.charAt(0).toUpperCase() + r.slice(1)}.</p>
        ))}
        <p>
          {replay.grade.state === "graded"
            ? `Poggle ${gradeWord(replay.grade).toLowerCase()} it${replay.grade.reasons.length ? `: ${replay.grade.reasons.join("; ")}` : "."}`
            : replay.grade.reason}
        </p>
      </div>
      <DataTable density="compact" className="border-t border-hairline">
        <Table>
          <THead>
            <TR>
              <TH />
              <TH numeric>{replay.baseline.label}</TH>
              <TH numeric>{replay.candidate.label}</TH>
            </TR>
          </THead>
          <TBody>
            {row("Completed", (v) => v.completed)}
            {row("Failed", (v) => v.failed)}
            {row("Stuck", (v) => v.stuck)}
            {row("Steps reached", (v) => v.stepsReached.length)}
            {row("Completed a week", (v) => Math.round(v.throughputPerWeek * 10) / 10)}
            {costShown ? row("Cost", (v) => formatMicros(v.costMicros)) : null}
          </TBody>
        </Table>
      </DataTable>
      <ReviewCases replay={replay} />
    </Card>
  );
}

function ReviewCases({ replay }: { replay: StoredReplay }) {
  const p = replay.practice;
  if (!p) return null;
  const proposals = new Map(replay.results.candidate.results.map((entry) => [entry.runId, entry]));
  const observed = new Map(replay.sources?.map((entry) => [entry.id, entry]));
  const cost = (n: number) => n ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 6, signDisplay: "always" }).format(n / 1_000_000) : "—";
  const entries = [...replay.results.baseline.results].sort((a, b) => Number(b.runId === p.example?.id) - Number(a.runId === p.example?.id));
  return <div className="border-t border-hairline">
    <div className="space-y-2 px-4 py-3 t-body text-ink-2">
      <h3 className="t-title-3 text-ink">Paired review / {replay.releasable ? "Passed at review" : "On hold"}</h3>
      <p>{p.more ? "Latest " : ""}{p.admitted} starts · {p.paired} paired · {p.open} open · {p.canceled} canceled</p>
      <p>{p.recovered} recovered · {p.lost} lost · {p.stuck} stuck · {p.drift} baseline mismatches · {p.corrected} corrected · {p.increasedCost} cost increases</p>
      {p.holds.length > 0 && <ul className="list-disc pl-4">{p.holds.map((h) => <li key={h}>{h}</li>)}</ul>}
      <p>Recorded answers test control flow and limits. Measure answer quality on independent work. Sign-off checks for new starts and corrections.</p>
      {replay.verification?.previous && <p>Verification attempt {replay.verification.attempt} · <Link href={"?replay=" + encodeURIComponent(replay.verification.previous)} className={LINK}>Prior attempt</Link></p>}
      {replay.candidate.loopId && <div className="flex flex-wrap gap-4">
        <Link className={LINK} href={"/loops/" + replay.candidate.loopId}>Loop overview</Link>
        <Link className={LINK} href={"/loops/" + replay.candidate.loopId + "?activation=" + encodeURIComponent(p.activationId)}>Baseline activation</Link>
        {p.example && <Link className={LINK} href={"/runs/" + p.example.id}>Inspect case</Link>}
      </div>}
    </div>
    {!!entries.length && <DataTable density="compact" className="border-t border-hairline">
      <Table>
        <THead><TR><TH>Journal</TH><TH>Actual</TH><TH>Baseline</TH><TH>Proposal</TH><TH numeric>Cost change</TH><TH>Reason</TH></TR></THead>
        <TBody>{entries.map((b) => {
          const c = proposals.get(b.runId)!;
          const run = observed.get(b.runId);
          return <TR key={b.runId} selected={b.runId === p.example?.id}>
            <TD><Link className={LINK} href={"/runs/" + b.runId}>{b.runId.slice(-10)}</Link></TD>
            <TD>{run?.status ?? "—"}{run?.corrected && " / corrected"}</TD>
            <TD>{b.status}</TD><TD>{c.status}</TD><TD numeric>{cost(c.costMicros - b.costMicros)}</TD>
            <TD>{(c.reason ?? b.reason ?? "—").replaceAll("_", " ")}</TD>
          </TR>;
        })}</TBody>
      </Table>
    </DataTable>}
  </div>;
}
