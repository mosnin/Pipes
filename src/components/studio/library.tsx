"use client";

import { useState } from "react";
import useSWR from "swr";
import { useCloud } from "@/components/cloud/data";
import { Action, canEdit, Filter, InputGroup, time } from "@/components/cloud/ui";
import { useShell } from "@/components/shell/preferences";
import { Input } from "@/components/ui/input";
import { callApi } from "@/components/runs/run-format";
import { fetcher } from "@/lib/swr";
import type { ModelSummary, SystemModel } from "@/domain/dynamics/service";
import { MODEL_TEMPLATES } from "@/domain/dynamics/archetypes";
import { fromDynamics } from "@/domain/studio/exchange";
import { assemble } from "@/domain/studio/assemble";
import { nest } from "@/domain/studio/composition";
import { type Book } from "@/domain/studio/format";
import { balance, blank, EXAMPLES } from "@/domain/studio/examples";
import { snapshot, summary, type IndexEntry, type Release, type StudyInfo, type StudyRecord } from "@/domain/studio/release";
import { message, useStudio, type Revision } from "./context";

export function newSession() {
  let current: Revision | undefined;
  const releases: Release[] = [];
  return {
    read: () => current,
    keep: (revision: Revision) => { current = revision; },
    list: () => releases.map(summary),
    find: (id: string) => releases.find((v) => v.id === id),
    save: (record: Release) => { if (!releases.some((r) => r.id === record.id)) releases.unshift(record); }
  };
}
export type Session = ReturnType<typeof newSession>;

const url = "/api/studio";
export function useLibrary(session?: Session) {
  const { guest } = useCloud();
  const { role, workspaceId } = useShell();
  const [busy, mark] = useState(false);
  const query = useSWR<IndexEntry[]>(guest ? null : [url, workspaceId], () => fetcher<IndexEntry[]>(url), { shouldRetryOnError: false });
  const editable = guest || canEdit(role);
  const entries = session?.list() ?? query.data ?? [];
  async function get(id: string) {
    const data = guest ? session?.find(id) : await fetcher<Release>(url + "?id=" + encodeURIComponent(id));
    if (!data) throw new Error("This version is unavailable.");
    return data;
  }
  async function save(book: Book, parent?: string): Promise<IndexEntry> {
    if (!editable) throw new Error("Ask a workspace editor to save this system.");
    if (busy) throw new Error("A save is already in progress.");
    mark(true);
    try {
      const a = assemble(book);
      if (session && guest) {
        const record = await snapshot(a, parent);
        session.save(record);
        return summary(record);
      }
      if (guest) throw new Error("Open a sample workspace to save this system.");
      const result = await callApi<IndexEntry>(url, { method: "POST", body: { book: a.book, parent } });
      if (!result.ok) throw new Error(result.message);
      await query.mutate();
      return result.data;
    } finally { mark(false); }
  }
  return { entries, get, save, busy, editable, error: query.error };
}

export function Library({ data, insert }: { data: ReturnType<typeof useLibrary>; insert: boolean }) {
  const { a, scope, change, load, notify, update, remember } = useStudio();
  const { guest } = useCloud();
  const { workspaceId } = useShell();
  const models = useSWR(guest ? null : ["/api/models", workspaceId], () => fetcher<{ models: ModelSummary[] }>("/api/models"), { shouldRetryOnError: false });
  const history = useSWR(guest ? null : [url + "?history", workspaceId], () => fetcher<StudyInfo[]>(url + "?history"), { shouldRetryOnError: false });
  const [q, query] = useState("");
  const [pending, mark] = useState(false);
  const matches = (text: string) => text.toLowerCase().includes(q.toLowerCase());
  const [name, setName] = useState("");
  const [unit, setUnit] = useState(insert ? a.book.time.unit : "day");
  const entries = data.entries.filter((s) => matches(s.name + " " + s.id));
  async function choose(get: () => Promise<Book> | Book, nestHere = insert, id?: string) {
    if (pending) return;
    mark(true);
    try {
      const book = await get();
      if (nestHere) {
        const result = nest(a, scope.path, book);
        update(() => result.book, "Inserted " + result.path, "Map", scope.path);
      } else load(book, id);
    } catch (e) { notify(message(e), true); }
    finally { mark(false); }
  }
  async function openStudy(id: string) {
    if (pending || guest) return;
    mark(true);
    try {
      const record = await fetcher<StudyRecord>(url + "?study=" + encodeURIComponent(id));
      const book = await data.get(record.release);
      load(book.book, book.id);
      remember(record.study);
      change("Experiment");
    } catch (e) { notify(message(e), true); }
    finally { mark(false); }
  }
  return <div className="st-scroll">
    <div className="st-header">
      <div><h2>{insert ? "Insert a system into " + scope.name : "System library"}</h2>
        <p>{insert ? "Each instance has independent state. A component uses the parent clock and requires the same time unit." :
          guest ? "Save systems and components in this tab. Download JSON to take a version with you." : "Immutable snapshots shared in this workspace."}</p>
      </div>
      <Action onClick={() => change("Map")}>Back to map</Action>
    </div>
    <div className="st-two">
      <div>
        <div className="st-block"><Filter label="Find a system" value={q} change={query} /></div>
        <div className="st-block"><h3>Saved versions</h3>
          {data.error && <p role="alert">{message(data.error)}</p>}
          {!entries.length && <p>{q ? "No matching versions." : "Save a system or a component to reuse it here."}</p>}
          {entries.map((s) => <div className="st-result" key={s.id}>
            <div><strong>{s.name}</strong><small>{s.systems} systems · {s.links} links · {s.unit} · {s.id.slice(3, 11)} · {time(s.created)}</small></div>
            <Action disabled={pending} onClick={() => choose(async () => (await data.get(s.id)).book, false, s.id)}>Open</Action>
            <Action disabled={pending || a.book.time.unit !== s.unit} onClick={() => choose(async () => (await data.get(s.id)).book, true)}>Insert</Action>
          </div>)}
        </div>
        {!guest && (history.error || !!history.data?.length) && <div className="st-block"><h3>Recorded experiments</h3>
          {history.error && <p role="alert">{message(history.error)}</p>}
          {history.data?.map((s) => {
            const title = data.entries.find((entry) => entry.id === s.release)?.name ?? s.release.slice(0, 11);
            return matches(title + " " + s.id + " " + s.release) && <div key={s.id} className="st-result">
              <div><strong>{title}</strong><small>{s.trials} runs · {s.confirmed ? "Confirmed" : "Unconfirmed"} · {s.id.slice(3, 11)} · {time(s.created)}</small></div>
              <Action disabled={pending} onClick={() => openStudy(s.id)}>Review</Action>
            </div>;
          })}
        </div>}
        {!guest && (models.error || !!models.data?.models.length) && <div className="st-block"><h3>Workspace models</h3>
          {models.error && <p role="alert">{message(models.error)}</p>}
          {models.data?.models.filter((m) => matches(m.name + " " + m.description)).map((m) =>
            <div className="st-result" key={m.id}>
              <div><strong>{m.name}</strong><small>{m.nodes} parts · {m.links} links · Revision {m.rev}</small></div>
              <Action disabled={pending} onClick={() => choose(async () => {
                const { model } = await fetcher<{ model: SystemModel }>("/api/models/" + encodeURIComponent(m.id));
                return fromDynamics(model.graph, model.name, model.description);
              }, false)}>Open a copy</Action>
            </div>)}
        </div>}
        <div className="st-block"><h3>Examples</h3>
          {EXAMPLES.filter((x) => matches(x.label + x.domain)).map((x) => {
            const book = x.build();
            return <div className="st-result" key={x.id}>
              <div><strong>{x.label}</strong><small>{x.domain} · {book.definitions.length} definitions · {book.time.unit}</small></div>
              <Action disabled={pending} onClick={() => choose(x.build, false)}>Open</Action>
              <Action disabled={pending || a.book.time.unit !== book.time.unit} onClick={() => choose(x.build, true)}>Insert</Action>
            </div>;
          })}
        </div>
        <div className="st-block"><h3>Dynamics templates</h3>
          {MODEL_TEMPLATES.filter((m) => matches(m.name + " " + m.summary)).map((m) =>
            <div key={m.id} className="st-result">
              <div><strong>{m.name}</strong><small>{m.summary}</small></div>
              <Action disabled={pending} onClick={() => choose(() => fromDynamics(m.graph, m.name, m.summary), false)}>Open</Action>
              <Action disabled={pending || a.book.time.unit !== m.graph.time.unit}
                onClick={() => choose(() => fromDynamics(m.graph, m.name, m.summary), true)}>Insert</Action>
            </div>)}
        </div>
      </div>
      <div className="st-block st-list">
        <h3>{insert ? "New subsystem" : "New system"}</h3>
        <InputGroup label="System name"><Input density="compact" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Name this system" /></InputGroup>
        <InputGroup label="Time unit"><Input density="compact" value={unit} onChange={(e) => setUnit(e.target.value)} readOnly={insert} /></InputGroup>
        <Action primary disabled={pending || !name.trim()} onClick={() => choose(() => blank(name.trim(), unit))}>Start empty</Action>
        <Action disabled={pending || !name.trim()} onClick={() => choose(() => balance(name.trim(), "item", unit))}>Start with a stock and flows</Action>
        <Action onClick={() => change("Source")}>Import JSON</Action>
      </div>
    </div>
  </div>;
}
