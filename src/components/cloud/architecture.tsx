"use client";

import { useState } from "react";
import useSWR from "swr";
import { useShell } from "@/components/shell/preferences";
import { SurfaceButton } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import type { SystemGraphService, SystemGraphVersion } from "@/domain/services/system_graph";
import { fromWorkflow } from "@/domain/systemgraph/from-workflow";
import type { SystemGraphContent } from "@/domain/systemgraph/version";
import { callApi } from "@/components/runs/run-format";
import { Action, canEdit, CloudTitle, Facts, Jump, Loading, Modes, Notice, Quiet, Refresh, Section, short, time } from "./ui";

type RecordData = Awaited<ReturnType<SystemGraphService["get"]>>;
type Level = Awaited<ReturnType<SystemGraphService["view"]>>;
type History = Pick<SystemGraphVersion, "id" | "seq" | "publishedAt">[];
const source = (content: SystemGraphContent) => JSON.stringify(content, null, 2);
const empty: SystemGraphContent = { graph: { outer: { inputs: [], outputs: [] }, nodes: [], inputs: {}, outputs: {} }, templates: {} };

function LevelView({ url, which, data }: { url: string; which: "draft" | "published"; data: RecordData }) {
  const [level, setLevel] = useState(1);
  const [path, setPath] = useState("");
  const query = useSWR<Level>(url + "?level=" + level + "&which=" + which, { shouldRetryOnError: false });
  const view = query.data?.view;
  const content = which === "published" ? data.published?.content : data.head?.draft;
  if (!view || !content) return <Loading error={query.error} retry={query.mutate} />;
  const chosen = view.boxes.find((b) => b.path === path) || view.boxes[0];
  const connections = Object.entries(view.inputs[view.boxes.indexOf(chosen)] ?? {});
  const outgoing = view.inputs.flatMap((inputs, index) => Object.entries(inputs).flatMap(([key, wire]) =>
    "path" in wire && wire.path === chosen?.path ? [{ name: key, path: view.boxes[index].path, output: wire.port }] : []));
  function name(path: string) {
    let graph = content!.graph;
    for (const [i, key] of path.split(".").entries()) {
      const node = graph.nodes.find((n) => n.id === key);
      if (!node) break;
      if (i === path.split(".").length - 1) return node.name;
      if ("expansion" in node) graph = node.expansion;
      else break;
    }
    return path;
  }
  return <>
    <div className="cloud-bar">
      <div className="cloud-actions">
        <Action disabled={level === 1} onClick={() => setLevel(level - 1)}>Collapse</Action>
        <span className="px-2">Level {level}</span>
        <Action disabled={level === 64 || !view.boxes.some((b) => !b.behaviour)} onClick={() => setLevel(level + 1)}>Expand</Action>
      </div>
      <small>{view.boxes.length} components · {view.outer.inputs.length} inputs · {view.outer.outputs.length} outputs</small>
    </div>
    <div className="cloud-split">
      <div className="cloud-table"><table>
        <thead><tr><th>Component</th><th>Type</th><th>Inputs</th><th>Outputs</th><th>Depth</th></tr></thead>
        <tbody>{view.boxes.map((box) => <tr key={box.path} data-selected={box.path === chosen?.path}>
          <td><SurfaceButton surface="link" onClick={() => setPath(box.path)}>{name(box.path)}</SurfaceButton><small className="summary">{box.path}</small></td>
          <td>{box.behaviour?.kind ?? "Composite"}</td><td>{box.iface.inputs.length}</td><td>{box.iface.outputs.length}</td><td>{box.depth}</td>
        </tr>)}</tbody>
      </table>{!chosen && <Quiet>This level has no components.</Quiet>}</div>
      {chosen && <div className="cloud-panel">
        <h2>{name(chosen.path)}</h2>
        <code>{chosen.path}</code>
        {!chosen.behaviour && <Action onClick={() => setLevel(level + 1)} disabled={level >= 64}>Expand components</Action>}
        <h3>Receives from</h3>
        {connections.map(([input, wire]) => <div key={input}>
          <small className="block">{input}</small>
          {"outer" in wire ? <span>External input / {wire.outer}</span> :
            <SurfaceButton surface="link" onClick={() => setPath(wire.path)}>{name(wire.path)} / {wire.port}</SurfaceButton>}
        </div>)}
        {!connections.length && <small>No incoming connections</small>}
        <h3>Sends to</h3>
        {outgoing.map((target) => <div key={target.path + "." + target.name}>
          <small className="block">{target.output}</small>
          <SurfaceButton surface="link" onClick={() => setPath(target.path)}>{name(target.path)} / {target.name}</SurfaceButton>
        </div>)}
        {Object.entries(view.outputs).map(([output, wire]) => wire.path === chosen.path &&
          <span key={output}>External output / {output}</span>)}
        <h3>Port contracts</h3>
        <Facts values={["inputs", "outputs"].flatMap((side) => chosen.iface[side as "inputs" | "outputs"].map((p): [string, string] =>
          [(side === "inputs" ? "In · " : "Out · ") + p.name, p.kind + " / " + p.schema.type]))} />
      </div>}
    </div>
  </>;
}

export function Architecture({ id }: { id: string }) {
  const { role } = useShell();
  const workflow = "/systems/" + encodeURIComponent(id);
  const endpoint = "/api" + workflow;
  const url = endpoint + "/graph";
  const { data, error, mutate } = useSWR<RecordData>(url, { shouldRetryOnError: false });
  const [mode, setMode] = useState<"draft" | "published" | "edit" | "history">("draft");
  const history = useSWR<History>(mode === "history" ? url + "?history" : null);
  const [edit, setEdit] = useState<{ text: string; rev: number }>();
  const [confirm, setConfirm] = useState<number>();
  const [failure, setFailure] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  if (!data) return <Loading error={error} retry={mutate} />;
  const { head, problems, published } = data;
  const rev = head?.rev ?? -1;
  const draft = source(head?.draft ?? empty);
  const dirty = !!edit && edit.text !== draft;
  const issue = problems.some((p) => p.severity === "error");
  const generate = async () => {
    setFailure(""); setStatus(""); setBusy(true);
    try {
      const result = await callApi<Parameters<typeof fromWorkflow>[0]>(endpoint);
      if (!result.ok) throw new Error(result.message);
      const text = source(fromWorkflow(result.data));
      setEdit({ text, rev });
      setMode("edit");
      setStatus("Imported as an unsaved graph. Expand the workflow at level two after saving.");
    } catch (e) { setFailure(e instanceof Error ? e.message : "Could not read workflow."); }
    finally { setBusy(false); }
  };
  const save = async (publish: boolean) => {
    setBusy(true); setFailure(""); setStatus("");
    try {
      const result = await callApi(url + "?rev=" + (publish ? confirm : (edit?.rev ?? rev)), {
        method: publish ? "POST" : "PUT", body: publish ? {} : JSON.parse(edit?.text ?? draft)
      });
      if (!result.ok) throw new Error(result.message);
      setConfirm(undefined); setEdit(undefined); setMode("draft");
      setStatus(publish ? "Published the reviewed architecture." : "Saved the graph draft.");
      await mutate().catch(() => setFailure("Saved. Refresh to view the latest graph."));
    } catch (e) { setFailure(e instanceof SyntaxError ? "Use valid JSON." : e instanceof Error ? e.message : "Could not save graph."); }
    finally { setBusy(false); }
  };
  const editable = canEdit(role);
  return <>
    <CloudTitle title="System graph" subline="Describe nested components and their port contracts. The workflow runs separately.">
      <Jump href={workflow}>Workflow</Jump><Jump href={workflow + "/observed"}>Observed map</Jump>
      <Refresh run={mutate} />
      {editable && mode === "edit" && <Action primary disabled={busy || (!dirty && !!head)} onClick={() => save(false)}>Save graph</Action>}
      {editable && mode === "draft" && head && <Action primary disabled={busy || dirty || issue || !!confirm} onClick={() => setConfirm(rev)}>Publish graph</Action>}
    </CloudTitle>
    <div className="cloud-bar">
      <Modes label="System graph views" value={mode} onSelect={(next) => { setMode(next); setConfirm(undefined); setFailure(""); }}
        choices={[["draft","Draft"], ["edit", editable ? "Edit JSON" : "Source"], ["published","Published"], ["history","Versions"]]} />
      <small>{head ? "Revision " + head.rev + " · " + head.versionCount + " versions" : "No graph yet"}{dirty && " · Unsaved edits"}</small>
    </div>
    {(failure || status || confirm !== undefined || (mode !== "published" && problems.length > 0)) && <div className="cloud-pad">
      <Notice>{failure}</Notice><Notice role="status">{status}</Notice>
      {mode !== "published" && problems.map((p, index) => <Notice key={index}>{p.severity} / {p.path} {p.message}</Notice>)}
      {confirm !== undefined && <div className="cloud-actions">
        <span>Publish the saved components and contracts from revision {confirm}?</span>
        <Action onClick={() => setConfirm(undefined)}>Cancel</Action>
        <Action disabled={busy} primary onClick={() => save(true)}>Confirm publication</Action>
      </div>}
    </div>}
    {mode === "edit" ? <div className="cloud-split">
      <div className="cloud-pad">
        <Textarea density="code" spellCheck={false} aria-label="Graph JSON" value={edit?.text ?? draft} readOnly={!editable}
          onChange={(e) => setEdit({ text: e.target.value, rev: edit?.rev ?? rev })} />
      </div>
      <div className="cloud-panel">
        <h2>Structure</h2><p>Each node has a behavior, an expansion, a published reference, or a template instance. Use one source per input.</p>
        <p>Importing treats workflow steps as opaque components and uses information ports. Review units, roles and behavior before publishing.</p>
        {editable && <>
          <Action disabled={dirty || busy} onClick={generate}>Import workflow structure</Action>
          {published && <Action disabled={dirty || busy} onClick={() => setEdit({ rev, text: source(published.content) })}>Copy published source</Action>}
          {edit && <Action disabled={busy} onClick={() => { setEdit(undefined); setFailure(""); setStatus(""); }}>Discard local edits</Action>}
        </>}
      </div>
    </div> : mode === "history" ? <Section title="Published versions">
      {!history.data ? <Loading error={history.error} retry={history.mutate} /> : !history.data.length ? <Quiet>No versions yet.</Quiet> :
        history.data.map((v) => <div className="cloud-bar" key={v.id}>
          <span>Version {v.seq} {v.id === published?.id && "· Current"}</span><code title={v.id}>{short(v.id)}</code><span>{time(v.publishedAt)}</span>
        </div>)}
    </Section> : mode === "published" && !published ? <Quiet>No published version.</Quiet> : !head ?
      <div className="cloud-pad cloud-form">
        <p>Start from this workflow or write a nested graph in JSON.</p>
        {editable && <div><Action primary disabled={busy || dirty} onClick={generate}>Import workflow structure</Action></div>}
      </div> : issue && mode === "draft" ? <Quiet>Resolve the saved graph errors in Edit JSON to explore its levels.</Quiet> :
        <LevelView data={data} key={mode + rev} url={url} which={mode} />}
  </>;
}
