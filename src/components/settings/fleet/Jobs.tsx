import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { CheckRow } from "@/components/settings/check-row";
import { examineRole, fleetLimits, readFleet } from "../../../../integrations/fabric1/fleet.mjs";
import { matches, title, reason, number, shift, type Job, type AssignmentBook, type FleetRequest } from "./shared";

type Props = { book: AssignmentBook; request: FleetRequest; change: (next: FleetRequest) => void };

function Editor({ job, book, request, change, close }: Props & { job?: Job; close: () => void }) {
  const [entry, setEntry] = useState<Job>(job ?? { id: "", zone: "default", mode: "read", skills: [] });
  const [query, search] = useState("");
  const control = useId();
  const list = Object.entries(book.skills).filter(([k,s]) =>
    [k, title(k), s.description, ...s.tools].join(" ").toLowerCase().includes(query.trim().toLowerCase()))
    .sort(([a],[b]) => a.localeCompare(b));
  const plan = matches(book,entry);
  const rename = (id: string) => job && job.id === id ? entry.id : id;
  const draft: FleetRequest = { ...request,
    jobs: job ? request.jobs.map(item => item.id === job.id ? entry : item) : [...request.jobs,entry],
    apart: request.apart.map(([a,b]) => [rename(a),rename(b)]) };
  const check = readFleet(book,draft);
  return <div className="fr-edit">
    <div className="fr-pair">
      <h3>{job ? "Edit " + title(job.id) : "Add job"}</h3>
      <Button variant="ghost" size="xs" onClick={close}>Cancel</Button>
    </div>
    <div className="fr-fields">
      <label>Job ID
        <Input value={entry.id} maxLength={48} density="compact" onChange={e => setEntry({...entry,id:e.target.value})}/>
      </label>
      <label>Trust zone
        <Input value={entry.zone} maxLength={48} density="compact" onChange={e => setEntry({...entry,zone:e.target.value})}/>
      </label>
      <div><label htmlFor={control}>Access</label>
        <Select id={control} size="sm" value={entry.mode} onValueChange={value => setEntry({...entry,mode:value === "task" ? "task" : "read"})}
          options={[{value:"read",label:"Read only"},{value:"task",label:"Task tools"}]}/>
      </div>
    </div>
    <p>Use a distinct lowercase ID. Jobs in different zones always use separate roles.
      Task access includes tools that can change data.</p>
    <div className="fr-pair">
      <h4>Skills · {entry.skills.length} of 8</h4>
      {entry.skills.length > 0 && <Button variant="ghost" size="xs" onClick={() => setEntry({...entry,skills:[]})}>Clear skills</Button>}
    </div>
    <Input density="compact" aria-label="Filter skills" placeholder="Find skills or tools" value={query} onChange={e => search(e.target.value)}/>
    <div className="fr-list">
      {list.map(([id,s]) => <CheckRow key={id} mono label={id} description={s.description} checked={entry.skills.includes(id)}
        onToggle={() => setEntry({...entry,skills: entry.skills.includes(id)
          ? entry.skills.filter(k => k !== id) : [...entry.skills,id]})}/>)}
      {!list.length && <p>No skills match.</p>}
    </div>
    {"error" in plan ? <p>{reason(plan.error)}</p> :
      <div><div className="fr-pair"><h4>{plan.mcpTools.length} tools · {number(plan.descriptorBytes)} B</h4>
        <span>{plan.changes.length} can change data</span></div>
        <code>{plan.mcpTools.join(", ")}</code>
      </div>}
    {"status" in check && check.reason !== "check_skills_and_mode" && <p role="status">{reason(check.reason)}</p>}
    <div><Button size="sm" disabled={"status" in check} onClick={() => {change(draft);close();}}>Save job</Button></div>
  </div>;
}

export function Jobs(props: Props) {
  const { request, book, change } = props;
  const [edit, set] = useState<string>();
  if (edit !== undefined) return <Editor {...props} close={() => set(undefined)} job={request.jobs.find(job => job.id === edit)}/>;
  const remove = (id: string) => change({
    ...request, jobs: request.jobs.filter(job => job.id !== id),
    apart: request.apart.filter(pair => !pair.includes(id))
  });
  return <div className="fr-edit">
    <div className="fr-pair"><h3>{request.jobs.length} jobs</h3>
      <div className="fr-buttons">
        <Button size="xs" variant="ghost" onClick={() => change(shift())}>Load 96-job example</Button>
        <Button size="sm" variant="secondary" onClick={() => set("")} disabled={request.jobs.length >= fleetLimits.jobs}>Add job</Button>
      </div>
    </div>
    <p>Assign each job its own responsibilities. Review the exact changes before approving a role.</p>
    {request.jobs.map(job => {
      const plan = matches(book,job);
      return <div key={job.id} className="fr-row">
        <div className="fr-brief"><strong title={job.id}>{title(job.id)}</strong><code>{/[-_]/.test(job.id) && job.id + " · "}{job.zone} · {job.mode}</code></div>
        <span>{job.skills.map(title).join(", ")}</span>
        <span>{"error" in plan ? reason(plan.error) : plan.mcpTools.length + " tools · " + number(plan.descriptorBytes) + " B"}</span>
        <div className="fr-buttons">
          <Button aria-label={"Edit " + job.id} size="xs" variant="secondary" onClick={() => set(job.id)}>Edit</Button>
          <Button aria-label={"Remove " + job.id} size="xs" variant="ghost" disabled={request.jobs.length <= 1}
            onClick={() => remove(job.id)}>Remove</Button>
        </div>
      </div>;
    })}
  </div>;
}

export function Separation({ book, request, change }: Props) {
  const options = request.jobs.map(j => ({value:j.id,label:j.id}));
  const [a, setA] = useState(options[0].value);
  const [b, setB] = useState(options[1]?.value ?? "");
  const existing = request.apart.some(row => row.includes(a) && row.includes(b));
  const inspect = a !== b && b ? examineRole(book, request, [a,b]) : undefined;
  return <div className="fr-edit">
    <h3>Separation of duties</h3>
    <p>Keep two jobs apart even if they need identical tools. These rules only affect this plan.
      Use a different principal for each role when you provision access.</p>
    <div className="fr-fields">
      <Select size="sm" aria-label="First job" value={a} options={options} onValueChange={setA}/>
      <Select size="sm" aria-label="Second job" value={b} options={options} onValueChange={setB}/>
      <Button size="sm" variant="secondary" disabled={!inspect || existing}
        onClick={() => change({...request,apart:[...request.apart,[a,b]]})}>Keep apart</Button>
    </div>
    <div role="status">
      {!inspect ? "Choose two different jobs." : "reason" in inspect ?
        reason(inspect.reason) + (inspect.needed ? " Requires " + number(inspect.needed) + (inspect.reason === "bytes" ? " bytes." : " extra reads per job.") : "") :
        "Can share a role. " + number(inspect.assignment.descriptorBytes) + " bytes and " +
        number(inspect.jobs.reduce((n,j) => n+j.added.length,0)) + " extra reads in total."}
    </div>
    <h4>Explicit rules · {number(request.apart.length)}</h4>
    {request.apart.map(([x,y],i) => <div className="fr-rule" key={x+":"+y}>
      <span>{title(x)} / {title(y)}</span>
      <Button size="xs" variant="ghost" aria-label={"Remove rule for "+x+" and "+y}
        onClick={() => change({...request,apart:request.apart.filter((_,j) => i !== j)})}>Remove</Button>
    </div>)}
  </div>;
}
