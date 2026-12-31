"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button, SurfaceButton } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { canonical } from "../../../../integrations/fabric1/assignment.mjs";
import { fleetLimits, readFleet, type FleetLimits, type FleetResult } from "../../../../integrations/fabric1/fleet.mjs";
import { Jobs, Separation } from "./Jobs";
import { Findings } from "./Results";
import { demo, reason, save, type Apply, type AssignmentBook, type FleetRequest, type Ready } from "./shared";
import "./fleet.css";

const views = ["Roles", "Compare", "Jobs", "Separation", "Source"] as const;
type View = (typeof views)[number];
type Report = { request: FleetRequest; book: AssignmentBook; result: FleetResult | null };
const fields: [keyof FleetLimits, string, number, number][] = [
  ["roles", "Role cap", 1, fleetLimits.jobs],
  ["perRole", "Jobs per role", 1, fleetLimits.perRole],
  ["reads", "Extra reads per job", 0, fleetLimits.reads],
  ["bytes", "Bytes per role", 1, fleetLimits.bytes]
];

function CheckFile({ plan }: { plan: Ready }) {
  const input = useRef<HTMLInputElement>(null);
  const [state, set] = useState("");
  const ticket = useRef(0);
  async function verify(file?: File) {
    if (!file) return;
    const current = ++ticket.current;
    set("Reading plan…");
    try {
      if (file.size > 8 * 1024 * 1024) throw Error();
      const json = JSON.parse(await file.text());
      if (current !== ticket.current) return;
      set(canonical(json) === canonical(plan)
        ? "Matches this request and the installed skill and tool definitions."
        : "Different plan. Check the jobs, constraints, tool definitions and skills.");
    } catch {
      if (current === ticket.current) set("Choose a plan in JSON up to 8 MiB.");
    }
  }
  return <>
    <input hidden aria-label="Saved plan" type="file" accept=".json,application/json" ref={input}
      onChange={e => { void verify(e.target.files?.[0]); e.target.value = ""; }}/>
    <Button size="xs" variant="ghost" onClick={() => input.current?.click()}>Check saved plan</Button>
    <Button size="xs" variant="secondary" onClick={() => save("fleet-plan",plan)}>Export plan</Button>
    {state && <p role="status" className="fr-feedback">{state}</p>}
  </>;
}

function Source({ book, request, load }: {
  book: AssignmentBook; request: FleetRequest; load: (next: FleetRequest) => void;
}) {
  const [text, update] = useState(() => JSON.stringify(request,null,2));
  const [error, warn] = useState("");
  const parse = () => {
    if (new TextEncoder().encode(text).length > 512 * 1024) return warn("Limit the request to 512 KiB.");
    try {
      const result = readFleet(book,JSON.parse(text));
      if ("status" in result) return warn((result.job ? result.job + " · " : "") + reason(result.reason));
      load(result);
    } catch { warn("Enter a valid JSON request."); }
  };
  return <div className="fr-edit">
    <div className="fr-pair"><h3>Request JSON</h3><Button size="sm" onClick={parse}>Load request</Button></div>
    <p>Paste a fleet request from the agent kit. Loading replaces the current jobs and limits.
      This editor stays on your device. Leave out names, secrets and task data.</p>
    {error && <p role="alert">{error}</p>}
    <Textarea density="code" aria-label="Request JSON" spellCheck={false} rows={18} value={text}
      onChange={e => { update(e.target.value);warn(""); }}/>
    <p>Changes take effect on load. Leaving this view discards uncommitted text.</p>
  </div>;
}

export function FleetPlanner({ book, apply }: { book: AssignmentBook; apply?: Apply }) {
  const [request, change] = useState<FleetRequest>(demo);
  const [view, set] = useState<View>("Roles");
  const [report, finish] = useState<Report>();
  const label = useId();
  const result = report?.request === request && report.book === book ? report.result : undefined;
  const limit = (key: keyof FleetLimits, value: number) => change({...request,limits:{...request.limits,[key]:value}});
  const load = (next: FleetRequest) => { change(next);set("Roles"); };
  useEffect(() => {
    let worker: Worker | undefined;
    const timer = window.setTimeout(() => {
      const done = (result: FleetResult | null) => {
        worker?.terminate();
        finish({ request, book, result });
      };
      try {
        worker = new Worker(new URL("./worker.ts",import.meta.url),{type:"module"});
        worker.onmessage = e => done(e.data);
        worker.onmessageerror = worker.onerror = () => done(null);
        worker.postMessage({ request,book });
      } catch { done(null); }
    },80);
    return () => { window.clearTimeout(timer);worker?.terminate(); };
  },[book,request]);
  return <section className="fr-board" aria-label="Fleet roles" aria-busy={result === undefined}>
    <div className="fr-pair fr-header">
      <h2>Access plan</h2>
      <div className="fr-buttons">
        <Button size="xs" variant="ghost" onClick={() => load(demo())}>Reset example</Button>
        <Button size="xs" variant="ghost" onClick={() => {
          const start = demo();
          change({...start,jobs:[{...start.jobs[0],id:"job",zone:"default"}],apart:[],limits:{...start.limits,reads:0,roles:1}});
          set("Jobs");
        }}>Start with one job</Button>
        <Button size="xs" variant="ghost" onClick={() => save("fleet-request",request)}
          disabled={result === undefined || result?.status === "invalid"}>Export request</Button>
        {result?.status === "ready" && <CheckFile plan={result}/>}
      </div>
    </div>
    <div className="fr-budget">
      {fields.map(([key,name,min,max]) => {
        const n = request.limits[key];
        return <label key={key}>
          {name}
          <Input density="compact" aria-label={name} type="number" min={min} max={max} title={min + " to " + max}
            value={Number.isFinite(n) ? n : ""} aria-invalid={!Number.isInteger(n) || n < min || n > max}
            onChange={e => limit(key,e.target.valueAsNumber)}/>
        </label>;
      })}
      <div>
        <label htmlFor={label}>Minimize first</label>
        <Select size="sm" id={label} value={request.priority}
          options={[{value:"access",label:"Extra reads"},{value:"bytes",label:"Total bytes"}]}
          onValueChange={value => change({...request,priority:value === "bytes" ? "bytes" : "access"})}/>
      </div>
    </div>
    <nav aria-label="Fleet planning" className="fr-tabs">
      {views.map(name => <SurfaceButton type="button" key={name} onClick={() => set(name)} aria-pressed={view === name}>{name}</SurfaceButton>)}
    </nav>
    {view === "Source" ? <Source book={book} request={request} load={load}/> :
      view === "Separation" ? <Separation book={book} request={request} change={change}/> :
      view === "Jobs" ? <Jobs book={book} request={request} change={change}/> :
      <Findings book={book} result={result} apply={apply} setCap={n => limit("roles",n)} compare={view === "Compare"}/>}
    <p className="fr-foot">Plans stay in this tab. Export before leaving. A role is a proposed set of MCP permissions.
      Planning never issues a token or changes membership.</p>
  </section>;
}
