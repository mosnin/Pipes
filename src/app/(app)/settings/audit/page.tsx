"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Download } from "@/components/ui/icon";
import { RelativeTime } from "@/components/ledger/relative-time";
import { SettingsSection, SettingsShell } from "@/components/settings/SettingsShell";
import { sentenceCase } from "@/components/settings/fact-list";
import { Group, GroupList, GroupRow, GroupSkeleton, MetaPill, useGroupState } from "@/components/ui/group-list";

type Day = "today" | "yesterday" | "earlier";
const DAY_TITLE: Record<Day, string> = { today: "Today", yesterday: "Yesterday", earlier: "Earlier" };

/** Which day group an event falls in, by the viewer's own calendar. */
function dayOf(iso: string): Day {
  const at = new Date(iso);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (at >= start) return "today";
  start.setDate(start.getDate() - 1);
  return at >= start ? "yesterday" : "earlier";
}

function transportOf(metadata: string | undefined) {
  try { return JSON.parse(metadata ?? "{}").transport ?? null; } catch { return null; }
}

export default function AuditSettingsPage() {
  const fieldId = useId();
  const [events, setEvents] = useState<any[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [actorType, setActorType] = useState("");
  const [actorId, setActorId] = useState("");
  const [actionPrefix, setActionPrefix] = useState("");
  const [systemId, setSystemId] = useState("");
  const [transport, setTransport] = useState("");
  const [outcome, setOutcome] = useState("");
  const [since, setSince] = useState("");
  const groups = useGroupState("audit");

  const queryFor = useCallback(() => {
    const query = new URLSearchParams();
    if (actorType) query.set("actorType", actorType);
    if (actorId) query.set("actorId", actorId);
    if (actionPrefix) query.set("actionPrefix", actionPrefix);
    if (systemId) query.set("systemId", systemId);
    if (transport) query.set("transport", transport);
    if (outcome) query.set("outcome", outcome);
    if (since) query.set("since", since);
    return query;
  }, [actorType, actorId, actionPrefix, outcome, since, systemId, transport]);

  // The first page for the current filters; "Load more" appends the next one.
  const load = useCallback(() => {
    fetch(`/api/settings/audit?${queryFor().toString()}`).then((r) => r.json()).then((d) => {
      setEvents(d.data?.items ?? []);
      setNextCursor(d.data?.nextCursor ?? null);
      setLoaded(true);
    });
  }, [queryFor]);

  const loadMore = () => {
    if (!nextCursor) return;
    const query = queryFor();
    query.set("cursor", nextCursor);
    setLoadingMore(true);
    fetch(`/api/settings/audit?${query.toString()}`)
      .then((r) => r.json())
      .then((d) => {
        setEvents((current) => [...current, ...(d.data?.items ?? [])]);
        setNextCursor(d.data?.nextCursor ?? null);
      })
      .catch(() => undefined)
      .finally(() => setLoadingMore(false));
  };

  useEffect(() => { load(); }, [load]);

  const filtered = Boolean(actorType || actorId || actionPrefix || systemId || transport || outcome || since);
  const csvHref = `/api/settings/audit?${new URLSearchParams({ actorType, actorId, actionPrefix, systemId, transport, outcome, since, format: "csv" }).toString()}`;

  return (
    <SettingsShell
      title="Audit log"
      description="Every protocol call and product signal recorded for this workspace, newest first."
      actions={
        <Button asChild variant="secondary" size="sm">
          <a href={csvHref}>
            <Download aria-hidden="true" />
            Export CSV
          </a>
        </Button>
      }
    >
      <SettingsSection title="Filters">
        <Card>
          <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Actor type" htmlFor={`${fieldId}-actor-type`}>
              <Select id={`${fieldId}-actor-type`} size="sm" value={actorType} onValueChange={setActorType} options={[{ value: "", label: "Any" }, { value: "user", label: "User" }, { value: "agent", label: "Agent" }]} />
            </Field>
            <Field label="Actor id" htmlFor={`${fieldId}-actor-id`}>
              <Input id={`${fieldId}-actor-id`} value={actorId} onChange={(e) => setActorId(e.target.value)} placeholder="usr_1" />
            </Field>
            <Field label="Action starts with" htmlFor={`${fieldId}-action`}>
              <Input id={`${fieldId}-action`} value={actionPrefix} onChange={(e) => setActionPrefix(e.target.value)} placeholder="protocol." />
            </Field>
            <Field label="Workflow id" htmlFor={`${fieldId}-system`}>
              <Input id={`${fieldId}-system`} value={systemId} onChange={(e) => setSystemId(e.target.value)} placeholder="sys_..." />
            </Field>
            <Field label="Transport" htmlFor={`${fieldId}-transport`}>
              <Select id={`${fieldId}-transport`} size="sm" value={transport} onValueChange={setTransport} options={[{ value: "", label: "Any" }, { value: "rest", label: "REST" }, { value: "mcp", label: "MCP" }]} />
            </Field>
            <Field label="Outcome" htmlFor={`${fieldId}-outcome`}>
              <Select id={`${fieldId}-outcome`} size="sm" value={outcome} onValueChange={setOutcome} options={[{ value: "", label: "Any" }, { value: "success", label: "Success" }, { value: "failure", label: "Failure" }]} />
            </Field>
            <Field label="Since" htmlFor={`${fieldId}-since`} hint="An ISO timestamp." className="sm:col-span-2">
              <Input id={`${fieldId}-since`} value={since} onChange={(e) => setSince(e.target.value)} placeholder="2026-11-01T00:00:00Z" />
            </Field>
          </div>
        </Card>
      </SettingsSection>

      {loaded && events.length === 0 ? (
        <EmptyState
          art="activity"
          variant={filtered ? "filtered" : "never"}
          title={filtered ? "No events match these filters" : "No audit events yet"}
          body={filtered ? "Clear a filter to widen the search." : "Events appear here once an agent calls the protocol or someone works on a workflow."}
        />
      ) : (
        <GroupList state={groups} hiddenLabels={DAY_TITLE} bleed flush aria-label="Audit events" className="mb-4">
          {!loaded ? (
            <GroupSkeleton rows={4} />
          ) : (
            (Object.keys(DAY_TITLE) as Day[]).map((day) => {
              const rows = events.filter((e) => dayOf(e.createdAt) === day);
              return (
                <Group key={day} id={day} title={DAY_TITLE[day]} count={rows.length} state={groups}>
                  {rows.map((e, index) => {
                    const via = transportOf(e.metadata);
                    return (
                      <GroupRow
                        key={e.id ?? `${e.createdAt}-${index}`}
                        title={<span className="t-mono-hash">{e.action}</span>}
                        meta={
                          <>
                            {e.outcome === "failure" ? <MetaPill tone="late">Failed</MetaPill> : e.outcome && e.outcome !== "success" ? <MetaPill>{sentenceCase(e.outcome)}</MetaPill> : null}
                            <MetaPill mono>{`${e.actorType}:${e.actorId}`}</MetaPill>
                            {via ? <MetaPill>{String(via).toUpperCase()}</MetaPill> : null}
                            <span className="t-mono-hash min-w-0 truncate text-faint max-md:hidden">{`${e.targetType}:${e.targetId ?? ""}`}</span>
                          </>
                        }
                        right={<RelativeTime at={Date.parse(e.createdAt)} />}
                      />
                    );
                  })}
                </Group>
              );
            })
          )}
        </GroupList>
      )}
      {nextCursor ? (
        <div className="flex justify-center">
          <Button variant="secondary" size="sm" onClick={loadMore} loading={loadingMore} disabled={loadingMore}>
            Load more
          </Button>
        </div>
      ) : null}
    </SettingsShell>
  );
}
