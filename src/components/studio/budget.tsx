"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { ViewLoading } from "@/components/ui/view-loading";
import { useCloud } from "@/components/cloud/data";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { Add } from "@/components/ui/icon";
import { describe } from "@/domain/studio/projection";
import { capacity, kernel } from "@/domain/studio/capacity";
import { change, freeName, occurrences } from "@/domain/studio/composition";
import { MAX_QUANTITY, type Pool, type Reservation } from "@/domain/studio/format";
import { Field, Head, Menu, instanceLabel, usePanelFocus } from "./controls";
import { CheckTabs } from "./checks";
import { Pick, useStudio } from "./context";
import { Status } from "./inspector";

const Reservation = dynamic(() => import("./reservation").then(m => m.ReservationReview), {loading: ViewLoading});
const Allowance = dynamic(() => import("./allowance").then(m => m.Allowance), {loading: ViewLoading});

function Reserve({ pool, path, cancel }: { pool: Pool; path: string; cancel: () => void }) {
  const { a, update } = useStudio();
  const scope = a.scopes.get(path)!;
  const def = scope.definition;
  const n = occurrences(a, def.id).length;
  const rule = def.reservations?.find((r) => r.pool === pool.id);
  const [own, choose] = useState(typeof rule?.own === "string" ? rule.own : "");
  const [mode, schedule] = useState<Reservation["mode"]>(rule?.mode ?? "concurrent");
  const set = (next?: Reservation) => {
    const ok = update(() => change(a.book, def.id, (d) => {
      const entries = (d.reservations ?? []).filter((r) => r.pool !== pool.id);
      if (next) entries.push(next);
      if (entries.length) d.reservations = entries;
      else delete d.reservations;
    }), next ? "Reservation saved" : "Reservation cleared");
    if (ok) cancel();
  };
  return <form className="st-list" onSubmit={(e) => {
    e.preventDefault();
    set({ pool: pool.id, own: own || Number(new FormData(e.currentTarget).get("own")), mode });
  }}>
    <h3>{instanceLabel(scope)}</h3>
    <small>{pool.name} · {n > 1 ? "This definition has " + n + " instances. Each uses its own settings." : "Local reservation"}</small>
    <Menu label="Reserve from" value={own} choose={choose}
      options={[{ value: "", label: "Fixed quantity" }, ...def.parts.filter((p) => p.kind === "constant").map((p) => ({ value: p.id, label: p.name + " · " + p.id }))]} />
    {!own && <Field label={"Own demand (" + pool.unit + ")"} name="own" type="number" min={0} max={MAX_QUANTITY} step={1} required
      defaultValue={typeof rule?.own === "number" ? rule.own : 0} />}
    <Menu label="Child systems" value={mode} choose={(v) => schedule(v as Reservation["mode"])}
      options={[{ value: "concurrent", label: "May overlap · sum" }, { value: "exclusive", label: "One at a time · maximum" }]} />
    <p>{mode === "exclusive" ? "Use only if child systems never overlap for this resource. The model assumes this schedule." :
      "Hold the local amount while all children reserve their peaks."}</p>
    <div className="st-actions"><Action primary type="submit">Save rule</Action><Action onClick={cancel}>Cancel</Action>{rule && <Action danger onClick={() => set()}>Clear</Action>}</div>
  </form>;
}

export function Capacity() {
  const {params} = useCloud();
  const [view, show] = useState(() => params.get("panel") ?? "");
  const pricing=view==="allowance",proof=view==="proof";
  const { a, report, update, change: go } = useStudio();
  const list = proof || pricing ? capacity(a) : report?.demands ?? capacity(a);
  const [active, select] = useState(() => params.get("pool") ?? list[0]?.id ?? "");
  const pool = list.find((x) => x.id === active) ?? list[0];
  const panel = usePanelFocus<{ path?: string; add?: boolean }>();
  const [critical, focus] = useState(false);
  const add = !pool || panel.value?.add;
  function save(form: FormData) {
    const id = add ? freeName("resource", list.map((p) => p.id)) : pool.id;
    const ok = update(() => {
      const next = structuredClone(a.book);
      const item = { name: String(form.get("name")), limit: Number(form.get("limit")), unit: String(form.get("unit")), id };
      if (add) (next.pools ??= []).push(item);
      else next.pools = next.pools?.map((p) => p.id === id ? item : p);
      return next;
    }, "Resource limit saved");
    if (ok) { panel.choose(); select(id); }
  }
  function remove() {
    update(() => {
      const next = structuredClone(a.book);
      next.pools = next.pools?.filter((p) => p.id !== pool.id);
      if (!next.pools?.length) delete next.pools;
      for (const d of next.definitions) {
        if (d.reservations) d.reservations = d.reservations.filter((r) => r.pool !== pool.id);
        if (!d.reservations?.length) delete d.reservations;
      }
      return next;
    }, "Limit and its reservations removed");
  }
  return <div className="st-scroll">
    <CheckTabs />
    {proof && pool ? <Head title="Capacity proof" detail="Check the installed design under its declared schedules. Scenario overrides are excluded.">
      <Action onClick={() => show("")}>All reservations</Action>
    </Head> : pricing && pool ? <Head title="Replacement limits" detail="Find the largest allowance that fits across repeated installations.">
      <Action onClick={() => show("")}>All reservations</Action>
    </Head> : <Head title="Resource limits" detail="Reserve whole units across every instance. A parent holds its own amount while its children run.">
      {pool && <Action onClick={() => { panel.choose(); show("proof"); }}>Capacity proof</Action>}
      {pool && <Action onClick={() => { panel.choose(); show("allowance"); }}>Replacement limits</Action>}
      <Action onClick={() => panel.choose({ add: true })} disabled={list.length === 16 || !list.length}><Add />Resource</Action>
    </Head>}
    {list.length > 1 && <nav className="st-segments">
      {list.map((x) => <SurfaceButton key={x.id} aria-pressed={x.id === pool.id} onClick={() => { select(x.id); panel.choose(); }}>
        <Status value={x.fits && x.declared === x.shares.length} />{x.name}</SurfaceButton>)}
    </nav>}
    {proof && pool ? <Reservation key={pool.id} poolId={pool.id} edit={path=>{show("");panel.choose({path});}}/> :
      pricing && pool ? <Allowance key={pool.id} poolId={pool.id}/> : <div className="st-two" data-editing={!!panel.value || !pool}>
      <div>
        <div className="st-block">
          {pool ? <>
            <div className="st-strip"><h3>{pool.name}</h3>
              <SurfaceButton onClick={() => focus(!critical)} aria-pressed={critical}>{critical ? "Show all" : "Peak contributors"}</SurfaceButton>
            </div>
            <div className="st-reading" data-issue={!pool.fits}>{pool.peak} / {pool.limit} <small>{pool.unit}</small></div>
            <p>{Math.abs(pool.margin)} {pool.unit} {pool.fits ? "remaining" : "over the limit"} · {pool.declared} of {pool.shares.length} declared</p>
            {pool.declared !== pool.shares.length && <p>Partial coverage. An undeclared system contributes zero locally and sums its children.</p>}
            <div className="st-cap-row st-muted"><span>System</span><span>Own</span><span>Combine</span><span>Peak</span><span /></div>
            {pool.shares.filter((r) => !critical || r.critical).map((row) => <div className="st-cap-row" key={row.path} data-issue={!row.fits}>
              <div style={{ paddingInlineStart: row.path ? Math.min(row.path.split(".").length, 6) * 10 : 0 }}>
                <Pick open path={row.path}>{describe(a, row.path)}</Pick><small>{row.path || "Root"}</small>
              </div>
              <span>{row.declared ? row.own : "–"}</span><small>{row.mode === "exclusive" ? "Max" : "Sum"}</small>
              <strong>{row.peak}</strong><Action aria-label={"Edit reservation at " + (row.path || "root")} onClick={() => panel.choose({ path: row.path })}>Edit</Action>
            </div>)}
          </> : <>
            <h3>No shared limit</h3><p>Choose a resource such as staff, tool calls or compute slots. Set a limit, then use Edit to assign each system its own demand.</p>
            <div className="st-inline"><Action onClick={() => go("Library")}>Open examples</Action><small>Research program includes a review limit.</small></div>
          </>}
        </div>
        <div className="st-block st-list">
          <h3>{pool ? (pool.engine === "pion-wasm" ? "Pion · WebAssembly" : "TypeScript fallback") : "How capacity is checked"}</h3>
          <p>Lean 4 proved the integer combination rule for finite reservation trees. Fabric1 compares each result with an independent sum or maximum. Scheduling assumptions, the compiler and simulated behavior are outside the proof.</p>
          <details><summary>Proof and build</summary><dl className="st-proof">
            <dt>Lean 4.36.0-rc2</dt><dd>{kernel.theorem}</dd>
            <dt>Proof SHA-256</dt><dd>{kernel.proof}</dd><dt>Pion source SHA-256</dt><dd>{kernel.source}</dd>
            <dt>WebAssembly SHA-256</dt><dd>{kernel.wasm}</dd>
          </dl></details>
        </div>
      </div>
      <div className="st-block" data-edit-focus>
        {!add && panel.value?.path !== undefined ? <Reserve key={panel.value.path} pool={pool} path={panel.value.path} cancel={() => panel.choose()} /> :
          <form key={add ? "add" : pool.id} className="st-list" onSubmit={(e) => { e.preventDefault(); save(new FormData(e.currentTarget)); }}>
            <h3>{add ? "New resource" : "Edit limit"}</h3>
            <Field label="Resource name" name="name" defaultValue={add ? "" : pool.name} placeholder="Compute slots" required />
            <Field label="Unit" name="unit" defaultValue={add ? "" : pool.unit} placeholder="slots" required />
            <Field label="Shared limit" name="limit" type="number" defaultValue={add ? "" : pool.limit} min={0} max={MAX_QUANTITY} step={1} required />
            <div className="st-actions"><Action type="submit" primary>{add ? "Add limit" : "Apply limit"}</Action>
              {add ? !!pool && <Action onClick={() => panel.choose()}>Cancel</Action> :
                <Action danger onClick={remove}>Remove limit</Action>}</div>
          </form>}
      </div>
    </div>}
  </div>;
}
