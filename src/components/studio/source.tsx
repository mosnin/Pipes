"use client";

import { useRef, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { Copy, Download } from "@/components/ui/icon";
import { Textarea } from "@/components/ui/input";
import { assemble } from "@/domain/studio/assemble";
import { decode, diagram, inventory } from "@/domain/studio/exchange";
import { extract, nest } from "@/domain/studio/composition";
import { Head, saveFile, toggleList } from "./controls";
import { message, useStudio } from "./context";

const views = ["System JSON", "Mermaid", "Inventory"] as const;
export function Source() {
  const { a, scope, notify, update, load } = useStudio();
  const [format, tab] = useState<typeof views[number]>("System JSON");
  const [deep, expand] = useState(false);
  const [draft, set] = useState(() => JSON.stringify(a.book, null, 2));
  const picker = useRef<HTMLInputElement>(null);
  const editable = format === "System JSON";
  const content = editable ? draft :
    format === "Mermaid" ? diagram(a, scope.path, deep ? 33 : 1) : JSON.stringify(inventory(a), null, 2);
  function apply(action: "verify" | "replace" | "insert" | "open") {
    try {
      const parsed = decode(draft), graph = assemble(parsed);
      if (action === "verify") return notify("Valid structure · " + graph.scopes.size + " systems, " + graph.wires.length + " links. Simulate to check behavior.");
      if (action === "open") load(parsed);
      else if (action === "replace") update(() => parsed, "Applied JSON", "Map", "");
      else update(() => nest(a, scope.path, parsed).book, "Inserted system into " + scope.name, "Map", scope.path);
    } catch (e) { notify(message(e), true); }
  }
  async function read(file?: File) {
    if (!file) return;
    try {
      if (file.size > 2_000_000) throw new Error("Choose a JSON file up to 2 MB.");
      const next = await file.text();
      set(next); tab("System JSON");
      notify("File loaded into the editor. Check it before opening or inserting.");
    } catch (e) { notify(message(e), true); }
    finally { if (picker.current) picker.current.value = ""; }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(content); notify("Copied " + format); }
    catch { notify("Select the source and use the system copy command.", true); }
  }
  const mmd = format === "Mermaid";
  return <div className="st-scroll st-source">
    {toggleList(views, format, tab, "Source formats")}
    <Head title={mmd ? scope.name : a.root.name} detail={editable ?
      "Apply edits to this system, open a separate version or insert a file as a child. Keep credentials out of definitions." :
      mmd ? "Directional graph for the current boundary. Dashed arrows mark delays. Heavy arrows carry material." :
        "One entry per system instance, with resolved ports and local counts."}>
      <Action onClick={copy}><Copy />Copy</Action>
      <Action onClick={() => saveFile(a.book.root + (mmd ? ".mmd" : editable ? ".json" : ".inventory.json"), content,
        mmd ? "text/plain" : "application/json")}><Download />Download</Action>
    </Head>
    <div className="st-block st-actions">
      {editable && <>
        <input hidden type="file" accept=".json,application/json" aria-label="Read system file" ref={picker} onChange={(e) => read(e.target.files?.[0])} />
        <Action onClick={() => picker.current?.click()}>Choose file</Action>
        <Action onClick={() => apply("verify")}>Validate</Action>
        <Action onClick={() => set(JSON.stringify(a.book, null, 2))}>Reset editor</Action>
        <span className="grow" />
        <Action onClick={() => apply("insert")}>Insert here</Action>
        <Action onClick={() => apply("open")}>Open as new</Action>
        <Action primary onClick={() => apply("replace")}>Apply edits</Action>
      </>}
      {mmd && <Action onClick={() => expand(!deep)}>{deep ? "Show current boundary" : "Expand all levels"}</Action>}
      {!editable && !!scope.path && <Action onClick={() => saveFile(scope.definition.id + ".json", JSON.stringify(extract(a, scope.path), null, 2))}>
        Download component
      </Action>}
      {!editable && <small>Read-only view of the applied system</small>}
    </div>
    <div className="st-editor">
      <Textarea aria-label={format} density="code" readOnly={!editable} spellCheck={false} wrap="off"
        value={content} onChange={(e) => set(e.target.value)} />
    </div>
  </div>;
}
