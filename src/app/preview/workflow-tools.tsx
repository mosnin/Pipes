"use client";

import { useState } from "react";
import { Button, SurfaceButton } from "@/components/ui/button";
import { Field, Input, SearchInput, Textarea } from "@/components/ui/input";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { Quiet, SectionLabel } from "@/components/editor/editor-ui";
import { StepType } from "@/components/editor/workspace-view";
import { groupByCategory, rankLibraryEntries } from "@/domain/templates/node_library";
import { accepts, sends, type Command, type Draft, type Placement } from "./workflow";

export type Prompt = { type: "insert"; placement: Placement } | { type: "edit" | "link"; id: string } | { type: "name" };

export function WorkflowTools({ prompt, draft, cancel, submit }: {
  prompt: Prompt; draft: Draft; cancel: () => void; submit: (cmd: Command) => void;
}) {
  const [query, setQuery] = useState("");
  const [target, setTarget] = useState("");
  const [error, setError] = useState("");
  const node = (id?: string) => draft.nodes.find((n) => n.id === id);
  const selected = "id" in prompt ? node(prompt.id) : undefined;
  const placement = prompt.type === "insert" ? prompt.placement : {};
  const pipe = draft.pipes.find((p) => p.id === placement.split);
  const from = node(placement.after ?? pipe?.fromNodeId);
  const to = node(placement.before ?? pipe?.toNodeId);
  const targets = draft.nodes.filter((n) => n.id !== selected?.id && accepts(n.type) &&
    !draft.pipes.some((p) => p.fromNodeId === selected?.id && p.toNodeId === n.id));
  const entries = rankLibraryEntries({ query, favorites: [], recents: [], context: {
    mode: pipe ? "selectedEdge" : from || to ? "selectedNode" : "canvas", sourceNodeType: from?.type, targetNodeType: to?.type
  } }).filter((e) => (!from || accepts(e.nodeType)) && (!to || sends(e.nodeType)));
  const categories = groupByCategory(entries);
  function save(command: Command) {
    try { submit(command); } catch (e) { setError(e instanceof Error ? e.message : "Check the selected steps."); }
  }
  const labels = { insert: "Insert step", link: "Connect steps", edit: "Edit step", name: "Rename workflow" };
  const description = prompt.type === "name" ? "The name appears on this draft and in new runs."
    : prompt.type === "edit" ? "Describe the work and what evidence the performer should return."
    : prompt.type === "link" ? "Choose where work goes after " + selected?.title + "."
    : from && to ? "Between " + from.title + " and " + to.title
    : from ? "After " + from.title : to ? "Before " + to.title : "Add an independent step, then connect it on the canvas.";
  return <Dialog open onOpenChange={(open) => { if (!open) cancel(); }}>
    <DialogContent>
      <DialogTitle>{labels[prompt.type]}</DialogTitle>
      <DialogDescription><span className="break-words">{description}</span></DialogDescription>
      {error && <p role="alert" className="t-caption text-critical-text">{error}</p>}
      {prompt.type === "insert" ? <DialogBody>
        <SearchInput aria-label="Find a step" placeholder="Find a step" autoFocus value={query}
          onChange={(e) => setQuery(e.target.value)} onClear={() => setQuery("")}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && entries.length) {
              e.preventDefault();
              save({ action: "insert", placement, type: categories[0].entries[0].nodeType });
            }
          }} />
        <div className="mt-3 max-h-[min(52dvh,460px)] overflow-y-auto overscroll-contain">
          {!entries.length && <Quiet>No compatible steps found.</Quiet>}
          {categories.map((g) => <section key={g.category} className="mb-3">
            <SectionLabel>{g.category}</SectionLabel>
            {g.entries.map((entry) => <SurfaceButton type="button" key={entry.nodeType} surface="libraryEntry" aria-label={entry.name}
              onClick={() => save({ action: "insert", placement, type: entry.nodeType })}>
              <StepType type={entry.nodeType} />
              <span className="t-caption text-ink-3">{entry.description}</span>
            </SurfaceButton>)}
          </section>)}
        </div>
      </DialogBody> : <form onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const title = String(data.get("name") || "");
        if (prompt.type === "link") save({ action: "link", source: prompt.id, target });
        else if (prompt.type === "name") save({ action: "name", name: title });
        else save({ action: "edit", id: prompt.id, title, description: String(data.get("description") || "") });
      }}>
        <DialogBody>
          {prompt.type === "link" ? targets.length ? <Field label="Next step" htmlFor="destination">
            <Select id="destination" aria-label="Next step" value={target} onValueChange={setTarget}
              options={targets.map((n) => ({ value: n.id, label: n.title }))} />
          </Field> : <Quiet>Every compatible step is connected. Add a step to create a new route.</Quiet>
          : <div className="grid gap-4">
            <Field label={prompt.type === "name" ? "Workflow name" : "Step title"} htmlFor="step-title">
              <Input name="name" id="step-title" defaultValue={selected?.title ?? draft.name} required autoFocus maxLength={120} />
            </Field>
            {prompt.type === "edit" && <Field label="Instructions" htmlFor="instructions">
              <Textarea id="instructions" name="description" maxLength={4000} rows={5} defaultValue={selected?.description} />
            </Field>}
          </div>}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={cancel}>Cancel</Button>
          <Button variant="primary" type="submit" disabled={prompt.type === "link" && !target}>{prompt.type === "link" ? "Connect" : "Save changes"}</Button>
        </DialogFooter>
      </form>}
    </DialogContent>
  </Dialog>;
}
