import { useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button, SurfaceButton } from "@/components/ui/button";
import type { FleetResult, Totals } from "../../../../integrations/fabric1/fleet.mjs";
import { number, reason, save, title, type Apply, type AssignmentBook, type Ready } from "./shared";

export function Comparison({ plan, setCap }: { plan: Totals; setCap: (count: number) => void }) {
  return <div className="fr-compare">
    <div className="fr-pair">
      <h3>Options by role count</h3>
      <span>{number(plan.feasible)} eligible groups of {number(plan.examined)} tested</span>
    </div>
    <div className="fr-table-wrap">
      <table aria-label="Options by role count" className="fr-table fr-numbers">
        <thead><tr><th>Roles</th><th>Extra reads</th><th>Total bytes</th><th>Peak bytes</th><th>Role cap</th></tr></thead>
        <tbody>{plan.options.map(row => <tr key={row.roles} data-active={plan.source.limits.roles === row.roles}>
          <th scope="row">{number(row.roles)}</th><td>{number(row.extra)}</td><td>{number(row.bytes)}</td><td>{number(row.peak)}</td>
          <td>{row.roles === plan.source.limits.roles ? "Current" :
            <Button size="xs" variant="ghost" aria-label={"Set cap to " + row.roles} onClick={() => setCap(row.roles)}>Set cap</Button>}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p>Each row shows the best grouping at exactly that count. The plan can use fewer roles than the cap.
      One extra read means one job gains one read tool. Bytes count the tool definitions once per role.</p>
    <p>{number(plan.individualBytes)} bytes with separate grants. The search split the jobs into {number(plan.components.length)} independent
      {plan.components.length === 1 ? " set" : " sets"} before testing combinations.</p>
    {plan.classes.some((n,i) => n < plan.components[i]) &&
      <p>Counted interchangeable jobs together. {plan.source.jobs.length} jobs reduce to {plan.classes.reduce((n,m) => n+m,0)} groups with identical responsibilities and separation rules. All job IDs stay in the result.</p>}
  </div>;
}

function Grants({ book, plan, focus, onFocus, apply }: {
  book: AssignmentBook; plan: Ready; focus: string; onFocus: (id: string) => void; apply?: Apply;
}) {
  const selected = plan.roles.findIndex(r => r.jobs.some(job => job.id === focus));
  const first = plan.roles.findIndex(r => r.jobs.some(j => j.added.length));
  const index = selected >= 0 ? selected : Math.max(0,first);
  const current = plan.roles[index];
  const assignment = current.assignment;
  const byJob = new Map(plan.source.jobs.map(job => [job.id,job]));
  const showRole = useRef<HTMLElement>(null);
  const matrix = useRef<HTMLDivElement>(null);
  const [filtering, toggle] = useState(false);
  const [needle, search] = useState("");
  const [effect, filter] = useState("all");
  const extraNames = new Set(plan.roles.flatMap(r => r.jobs.flatMap(j => j.added)));
  const all = [...new Set(plan.roles.flatMap(role => role.assignment.mcpTools))].sort();
  const tools = !filtering ? all : all.filter(t => {
    const key = needle.trim().toLowerCase().replaceAll(" ","_");
    return t.includes(key) && (effect === "all" || (effect === "added" ? extraNames.has(t) : book.tools[t].effect !== "read"));
  });
  const select = (id: string) => {
    onFocus(id);
    if (showRole.current && matrix.current && showRole.current.getBoundingClientRect().top > matrix.current.getBoundingClientRect().bottom)
      showRole.current.focus();
  };
  const extra = current.jobs.flatMap(j => j.added.map(name => [j.id, name]));
  return <div className="fr-split">
    <div className="fr-grants">
      <div className="fr-pair fr-matrix-head"><div className="fr-legend"><span><b>✓</b> Read</span><span><b className="fr-added">+</b> Extra read</span><span><b>W</b> Can change data</span></div>
        <Button size="xs" variant="ghost" aria-expanded={filtering} onClick={() => toggle(!filtering)}>
          {filtering ? "Show all tools" : "Filter tools"}
        </Button>
      </div>
      {filtering && <div className="fr-filter">
        <Input aria-label="Find tool" density="compact" placeholder="Find tool" value={needle} onChange={e => search(e.target.value)}/>
        <Select size="sm" aria-label="Tool effect" value={effect} onValueChange={filter}
          options={[{value:"all",label:"All tools"},{value:"added",label:"Extra reads"},{value:"write",label:"Changes"}]}/>
      </div>}
      {filtering && <p role="status">{tools.length} of {all.length} tools visible. The role assignment stays unchanged.</p>}
      <div ref={matrix} className="fr-table-wrap" tabIndex={0} role="region" aria-label="Tools by job">
        <table className="fr-table fr-matrix">
          <thead><tr><th>Role / job</th>{tools.map(name => <th key={name} scope="col" title={name}>{title(name)}</th>)}</tr></thead>
          {plan.roles.map((role,i) => <tbody key={role.jobs[0].id} data-active={index === i}>
            {role.jobs.map(({ id, added }, j) => <tr key={id}>
              <th scope="row">
                <SurfaceButton type="button" aria-pressed={index === i} aria-label={"Inspect role " + (i+1) + " for " + id}
                  onClick={() => select(id)} title={id}>
                  <span>{j ? "" : "R" + (i+1)}</span>{title(id)}
                </SurfaceButton>
              </th>
              {tools.map(name => {
                const included = role.assignment.mcpTools.includes(name);
                const more = added.includes(name);
                const write = book.tools[name].effect !== "read";
                const label = !included ? "Unavailable" : more ? "Extra read" : write ? "Can change data" : "Read";
                return <td key={name} title={id + " · " + name + " · " + label}
                  aria-label={name + " · " + label} className={more ? "fr-added" : ""}>
                  {!included ? <span aria-hidden="true">·</span> : more ? "+" : write ? "W" : "✓"}
                </td>;
              })}
            </tr>)}
          </tbody>)}
        </table>
      </div>
      <p>Select a job to inspect its role. A person must approve each grant and assign a distinct principal to each role.</p>
    </div>
    <aside ref={showRole} tabIndex={-1} className="fr-detail" aria-label="Selected role">
      <div className="fr-pair"><h3>Role {index + 1}</h3><span>{current.zone} · {assignment.mode} · {number(assignment.descriptorBytes)} B</span></div>
      <div>{current.jobs.map(job => <div className="fr-brief" key={job.id}>
        <strong title={job.id}>{title(job.id)}</strong>{/[-_]/.test(job.id) && <code>{job.id}</code>}<span className="block">{byJob.get(job.id)?.skills.map(title).join(", ")}</span>
      </div>)}</div>
      <div className="fr-indent">
        <h4>{extra.length ? "Additional reads" : "No additional reads"}</h4>
        {extra.map(([id,name]) => <div key={id + "." + name}>{title(id)} → <code>{name}</code></div>)}
      </div>
      <details open>
        <summary>Exact tools · {assignment.mcpTools.length}</summary>
        {assignment.mcpTools.map(name => <div key={name} className="fr-pair">
          <code>{name}</code><span>{book.tools[name].effect}</span>
        </div>)}
      </details>
      <div><h4>Capabilities</h4><code>{assignment.capabilities.join(", ")}</code></div>
      <div className="fr-buttons">
        <div className="fr-jump"><Button size="xs" variant="ghost" onClick={() => matrix.current?.focus()}>Back to tools</Button></div>
        <Button size="xs" variant="secondary" onClick={() => save("role-" + (index+1),assignment)}>Export assignment</Button>
        {apply && <Button size="xs" onClick={() => apply(assignment,"Role " + (index+1) + " · " + current.jobs[0].id)}>
          Use in token form
        </Button>}
      </div>
    </aside>
  </div>;
}

export function Findings({ result, book, apply, setCap, compare }: {
  result?: FleetResult | null; book: AssignmentBook; apply?: Apply; setCap: (k: number) => void; compare: boolean;
}) {
  const [focus, setFocus] = useState("");
  if (result === undefined) return <p role="status">Checking assignments…</p>;
  if (result === null) return <p role="alert">Role planning is unavailable. Run the offline kit on this request.</p>;
  if (result.status === "invalid") return <p role="alert">{result.job && title(result.job) + " · "}{reason(result.reason)}</p>;
  if (result.status === "bounded") return <div role="alert" className="fr-alert">
    <h3>Search limit reached</h3>
    <p>{result.component.length} connected jobs in {result.classes} distinct groups require more than {number(result.limit)} count combinations. No result was established.
      Review independent responsibilities or plan separate teams.</p>
    <code>{result.component.join(", ")}</code>
  </div>;
  if (result.status === "blocked") return <>
    <div className="fr-alert" role="alert">
      {result.reason === "roles" ? <>
        <h3>At least {result.minimum} roles needed</h3>
        <p>This smallest conflicting set already exceeds the cap of {result.source.limits.roles}. Review the roles or increase the cap.</p>
        <strong>{result.obstruction.map(title).join(" · ")}</strong>
        <div><Button size="xs" variant="secondary" onClick={() => setCap(result.minimum)}>Set cap to {result.minimum}</Button></div>
      </> : <>
        <h3>{title(result.obstruction[0])} needs {number(result.needed)} bytes</h3>
        <p>The definitions for this job alone exceed the per-role limit. Check its required skills or raise the byte limit.</p>
      </>}
    </div>
    {result.reason === "roles" && compare && <Comparison plan={result} setCap={setCap}/>}
  </>;
  return <>
    <div className="fr-narrative" role="status">
      <strong>{result.selected.roles} {result.selected.roles === 1 ? "role" : "roles"} for {result.source.jobs.length} {result.source.jobs.length === 1 ? "job" : "jobs"}</strong>
      <span>{number(result.selected.extra)} extra {result.selected.extra === 1 ? "read" : "reads"}</span>
      <span>{number(result.selected.bytes)} B total</span>
      <span>{number(result.selected.peak)} B peak</span>
    </div>
    {compare ? <Comparison plan={result} setCap={setCap}/> :
      <Grants book={book} plan={result} focus={focus} onFocus={setFocus} apply={apply}/>}
  </>;
}
