"use client";

import { useState } from "react";
import { SurfaceButton } from "@/components/ui/button";
import { Action } from "@/components/cloud/ui";
import { Add, ChevronRight, Dismiss } from "@/components/ui/icon";
import { editDefinition } from "@/domain/studio/editing";
import { occurrences } from "@/domain/studio/composition";
import { identifier, protocolSchema, within, unprefix, type ModeRule, type Predicate, type Protocol } from "@/domain/studio/format";
import { Field, Head, instanceLabel, Menu, toggleList, usePanelFocus } from "./controls";
import { useStudio } from "./context";

const labels = {
  states:"State", transitions:"Transition", sync:"Joint event", rules:"Rule", blocks:"Interlock"
};
type Section = keyof typeof labels;
type Edit = { type:Section; index:number };
const sections = Object.keys(labels) as Section[];
const tabs = ["States","Transitions","Joint events","Rules","Interlocks"] as const;
const descriptions = {
  states:"Define modes for this instance. Set one entry point. Terminal states have no outgoing transitions.",
  transitions:"Name each event and choose its destination. Conditions must all hold before the event occurs.",
  sync:"Combine local and child events into one atomic step. Forward a single event to make it visible one level higher.",
  rules:"Check which combinations can occur, which are forbidden and whether the system can always reach its goal.",
  blocks:"Stop a controlled event whenever all of these conditions hold. External events cannot be disabled."
};
const ruleNames: Record<ModeRule["kind"],string> = {
  forbid:"Never reach",reach:"Can reach",recover:"Can reach from anywhere",eventually:"Must eventually reach", recur:"Must return repeatedly"
};
const condition = (tests?:Predicate[]) => (tests || []).map((c) => (c.path || "Here") + (c.not ? " ≠ " : " = ") + c.state).join(" and ");
function line(p:Protocol, {type,index:i}:Edit) {
  if (type === "states") {
    const s=p.states[i];
    return [s.name,[s.id,s.id === p.initial && "Initial", s.terminal && "Terminal"].filter(Boolean).join(" · ")];
  }
  if (type === "transitions") {
    const t=p.transitions[i];
    return [t.name || t.on,[t.from + " → " + t.to,t.external ? "External" : "Controlled",condition(t.when)].filter(Boolean).join(" · ")];
  }
  if (type === "sync") {
    const e=p.sync[i];
    return [e.name,[e.members.join(" + "),condition(e.when)].filter(Boolean).join(" · ")];
  }
  if (type === "rules") {
    const r=p.rules[i];
    return [r.name,ruleNames[r.kind] + " · " + condition(r.when) + (r.after ? " after " + condition(r.after) : "")];
  }
  const b=p.blocks[i];
  return [b.event,condition(b.when)];
}

export function MachineBuilder({open}:{open:()=>void}) {
  const { a,scope } = useStudio();
  const [which,choose] = useState(scope.path);
  const system = a.scopes.get(which) ?? a.root;
  return <>
    <Head title="State machines" detail="Each occurrence keeps its own state. Coordinate events at their common boundary.">
      <Action primary onClick={open} disabled={!a.network}>Check states</Action>
    </Head>
    <div className="st-block st-machine-head">
      <Menu label="System boundary" options={[...a.scopes.values()].map((s) => ({ value:s.path,label:instanceLabel(s) }))} value={system.path} choose={choose} />
      <small>{system.definition.protocol?.states.length ?? 0} local states · {system.definition.protocol?.transitions.length ?? 0} transitions</small>
    </div>
    <Boundary key={system.path} path={system.path} />
  </>;
}

function Boundary({path}:{path:string}) {
  const { a,update } = useStudio();
  const s = a.scopes.get(path)!;
  const preset = s.definition.protocol;
  const p = preset ?? protocolSchema.parse({});
  const count = occurrences(a,s.definition.id).length;
  const [local,isolate] = useState(false);
  const [tab,view] = useState<typeof tabs[number]>(p.states.length || !p.sync.length ? "States" : "Joint events");
  const type = sections[tabs.indexOf(tab)];
  const {value,choose} = usePanelFocus<Edit>();
  function save(next:Protocol) {
    const empty = !next.rotation && !next.counter && sections.every((key) => !next[key].length);
    const ok = update(() => editDefinition(a,path,[{ op:"protocol",value:empty ? null : next }],local), "Updated " + s.name);
    if (ok) choose();
  }
  return <div className="st-two st-boundary" data-editing={!!value}>
    <div>
      {toggleList(tabs,tab,(v) => { view(v); choose(); },"Machine definitions")}
      <div className="st-block st-list">
        <div className="st-strip">
          <h3>{tab} · {p[type].length}</h3>
          <SurfaceButton onClick={() => choose({type,index:-1})}><Add />Add {labels[type].toLowerCase()}</SurfaceButton>
        </div>
        <p>{descriptions[type]}</p>
        {p.counter && (type==="rules" || type==="blocks") && <div className="st-list">
          <strong>Event counter · {p.counter.id}</strong>
          <small>{[p.counter.event,...p.counter.also ?? []].join(" or ")} · {p.counter.mode==="wrap" ? "Repeats every "+p.counter.values : "Stops at "+(p.counter.values-1)}</small>
          <p>Only a fired event advances this counter. A block can use its value. Compare alternatives on the original version.</p>
        </div>}
        {p.rotation && type==="rules" && <div className="st-list">
          <strong>Service cycle · {p.rotation.id}</strong>
          <small>{p.rotation.goals.join(" → ")}</small>
          <p>The cycle reads these rules in order. Check its bounds in Progress policy. Edit the source version to compare a different order.</p>
        </div>}
        <div className="st-builder-list">
          {p[type].map((_,index) => {
            const [name,desc] = line(p,{type,index});
            return <SurfaceButton key={index} surface="studioRow" aria-pressed={value?.index === index} onClick={() => choose({type,index})}>
              <span className="st-clip">{name}<small>{desc}</small></span><ChevronRight />
            </SurfaceButton>;
          })}
        </div>
        {!p.states.length && type === "states" && <div className="st-actions">
          <Action primary onClick={() => choose({type,index:-1})}>Create first state</Action>
          <Action onClick={() => save({ ...p,initial:"idle", states:[{id:"idle",name:"Idle"},{id:"running",name:"Running"}],
            transitions:[{from:"idle",on:"start",to:"running"},{from:"running",on:"stop",to:"idle"}] })}>Start with an on/off switch</Action>
        </div>}
      </div>
    </div>
    <aside className="st-block st-list st-form-side" data-edit-focus>
      {count > 1 && <Menu label="Apply edits to" options={[{value:"all",label:"All " + count + " instances"},{value:"one",label:"This instance"}]}
        value={local ? "one" : "all"} choose={(v) => isolate(v==="one")} />}
      {value ? <BuilderForm key={value.type + "/" + value.index} path={path} p={p} edit={value} save={save} done={() => choose()} /> : <>
        <h3>{s.name}</h3><small>{path || "root"}</small>
        <p>Use transitions to model changes, joint events for coordination and rules to check the combined system.</p>
        <div>{sections.map((v,i) => <SurfaceButton key={v} surface="studioRow" onClick={() => view(tabs[i])}>
          <span className="st-clip">{tabs[i]}</span><small>{p[v].length}</small><ChevronRight />
        </SurfaceButton>)}</div>
        {!!a.network?.exports.get(path)?.length && <><h3>Visible to parent</h3><p>{a.network.exports.get(path)?.join(", ")}</p></>}
      </>}
    </aside>
  </div>;
}

type Fields = { path:string; p:Protocol; edit:Edit; save:(p:Protocol)=>void; done:()=>void };
function BuilderForm({path,p,edit:{type,index},save,done}:Fields) {
  const { a,notify } = useStudio();
  const s = a.scopes.get(path)!;
  const exists = index >= 0;
  const t = type === "transitions" ? p.transitions[index] : undefined;
  const r = type === "rules" ? p.rules[index] : undefined;
  const m = type === "states" ? p.states[index] : undefined;
  const b = type === "blocks" ? p.blocks[index] : undefined;
  const j = type === "sync" ? p.sync[index] : undefined;
  const states = p.states.map((v) => ({value:v.id,label:v.name + " · " + v.id}));
  const used = new Set(p.sync.filter((entry) => entry !== j).flatMap((entry) => entry.members));
  const members = [...new Set([...p.transitions.map((e) => e.on),
    ...[...s.children].flatMap(([id,child]) => (a.network?.exports.get(child.path) || []).map((event) => id + "." + event))])]
    .filter((v) => !used.has(v));
  const [items,setItems] = useState<string[]>(j?.members ?? []);
  const [when,setWhen] = useState<Predicate[]>(r?.when ?? t?.when ?? b?.when ?? j?.when ?? []);
  const [after,setAfter] = useState<Predicate[]>(r?.after ?? []);
  const [rule,setRule] = useState<ModeRule["kind"]>(r?.kind ?? "forbid");
  const [kind,setKind] = useState(m?.terminal ? "Terminal" : "Regular");
  const [first,setFirst] = useState(!states.length || m?.id === p.initial ? "Yes" : "No");
  const [policy,control] = useState(t?.external ? "External" : "Controlled");
  const [from,start] = useState(t?.from ?? p.states.find((q) => !q.terminal)?.id ?? "");
  const [to,end] = useState(t?.to ?? p.states.find((q) => q.id !== from)?.id ?? from);
  const events = (a.network?.actions ?? []).filter((v) => !v.external && (!path || v.id.startsWith(path+"."))).map((v) => unprefix(v.id,path));
  if (b && !events.includes(b.event)) events.push(b.event);
  const [event,block] = useState(b?.event ?? events[0] ?? "");
  const [name,rename] = useState(m?.name ?? t?.name ?? r?.name ?? j?.name ?? "");
  const [key,identify] = useState(m?.id ?? r?.id ?? j?.id ?? t?.on ?? "");
  const fallback = name.toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/^[^a-z]+|_+$/g,"").slice(0,64);
  const id = key.trim() || fallback;
  const field = type === "transitions" ? "Event ID" : "ID";
  const next = () => structuredClone(p);
  function submit() {
    const v = next();
    if (type !== "blocks" && !identifier.safeParse(id).success) return notify("Use a lowercase ID starting with a letter. It may contain digits and underscores.",true);
    const change = { id, name:name.trim() || id };
    const i = exists ? index : p[type].length;
    if (type === "states") {
      v.states[i] = { ...change,terminal:kind === "Terminal" || undefined };
      if (first === "Yes") v.initial = id;
      else if (m && p.initial === m.id) return notify("Set another state as initial first.",true);
    } else if (type === "transitions") {
      v.transitions[i] = { from,to,name:change.name,on:id,external:policy === "External" || undefined,when:when.length ? when : undefined };
    } else if (type === "sync") {
      v.sync[i] = { ...change,members:items,when:when.length ? when : undefined };
    } else if (type === "rules") {
      v.rules[i] = { ...change,kind:rule,when,after:rule === "eventually" && after.length ? after : undefined };
    } else v.blocks[i] = { event,when };
    save(v);
  }
  function remove() {
    const v = next();
    v[type].splice(index,1);
    if (m && m.id === v.initial) {
      if (v.states.length) return notify("Choose a new initial state before removing this one.",true);
      delete v.initial;
    }
    save(v);
  }
  return <form className="st-list" onSubmit={(e) => { e.preventDefault(); submit(); }}>
    <h3>{exists ? "Edit " : "New "}{labels[type].toLowerCase()}</h3>
    {type !== "blocks" && <>
      <Field label="Name" value={name} onChange={(e) => rename(e.target.value)} maxLength={120} placeholder={type==="rules" ? "Safe shutdown" : type==="states" ? "Running" : "Start"} />
      <Field label={field} value={key} placeholder={fallback || "lowercase_id"} maxLength={64} onChange={(e) => identify(e.target.value)}
        help={type==="transitions" ? "Reuse an event ID for the same event in a different state." : undefined} />
    </>}
    {type === "states" && <>
      <Menu label="Initial state" value={first} choose={setFirst} options={["Yes","No"]} disabled={!states.length} />
      <Menu label="State type" value={kind} choose={setKind} options={["Regular","Terminal"]} />
    </>}
    {type === "transitions" && <>
      <Menu label="From state" value={from} choose={start} options={states.filter((_,i) => !p.states[i].terminal)} />
      <Menu label="To state" value={to} choose={end} options={states} />
      <Menu label="Control" value={policy} choose={control} options={["Controlled","External"]} help="Interlocks cannot block external events." />
      {!from && <small>Add a regular state first.</small>}
    </>}
    {type === "sync" && <>
      <h3>Participants · {items.length}</h3>
      {!members.length && <small>Add transitions in this system or a child first.</small>}
      <div className="st-joint-events">{members.map((v) =>
        <SurfaceButton key={v} surface="studioRow" aria-pressed={items.includes(v)}
          onClick={() => setItems(items.includes(v) ? items.filter((k) => k !== v) : [...items,v])}>
          <span className="st-clip">{v}</span>{items.includes(v) ? <Dismiss /> : <Add />}</SurfaceButton>)}</div>
    </>}
    {type === "rules" && <Menu label="Requirement" value={rule} choose={(v) => setRule(v as ModeRule["kind"])}
      options={Object.entries(ruleNames).map(([value,label]) => ({value,label}))}
      help={rule === "eventually" ? "Every continuation must meet the goal. Leave the trigger empty to start at the initial state." : rule === "recur" ? "Every path from every reachable state must reach this checkpoint. A terminal stop must meet it." : undefined} />}
    {type === "blocks" && <Menu label="Controlled event" value={event} options={events} choose={block} help={!events.length ? "No controllable event is visible here." : undefined} />}
    {type !== "states" && <Conditions memory={type==="blocks"} title={type==="rules" ? "Target" : type==="blocks" ? "Block when" : "Guards"} path={path}
      value={when} set={setWhen} required={type==="rules" || type==="blocks"} />}
    {type === "rules" && rule === "eventually" && <Conditions title="Trigger" path={path} value={after} set={setAfter} />}
    <div className="st-actions">
      <Action primary type="submit" disabled={type==="transitions" && !from || type==="blocks" && !event ||
        type==="sync" && !items.length || (type==="rules" || type==="blocks") && !when.length}>Save {labels[type].toLowerCase()}</Action>
      <Action onClick={done}>Cancel</Action>
      {exists && <Action danger onClick={remove}>Remove</Action>}
    </div>
  </form>;
}

function Conditions({title,path,value,set,required,memory}:{memory?:boolean;title:string;path:string;value:Predicate[];set:(v:Predicate[])=>void;required?:boolean}) {
  const { a } = useStudio();
  const options = (a.network?.regions ?? []).filter((r) => (memory || (!r.rotation && !r.counter)) && within(r.path,path)).map((r) => ({
    label:r.rotation ? "Service cycle · "+r.path : r.counter ? "Event counter · "+r.path : instanceLabel(a.scopes.get(r.path)!), value:unprefix(r.path,path), states:r.states.map((v) => ({value:v.id,label:v.name}))
  }));
  return <div className="st-list">
    <div className="st-strip"><h3>{title}{!required && " (optional)"}</h3>
      <SurfaceButton disabled={!options.length || value.length>=64} onClick={() => set([...value,{path:options[0].value,state:options[0].states[0].value}])}>
        <Add />Add condition
      </SurfaceButton>
    </div>
    {value.map((item,i) => {
      const change = (v:Predicate) => set(value.map((old,j) => i===j ? v : old));
      return <div className="st-list st-condition" key={i}>
        <Menu label={title + " machine " + (i+1)} value={item.path} options={options}
          choose={(path) => change({...item,path,state:options.find((o) => o.value === path)!.states[0].value})} />
        <div className="st-actions">
          <SurfaceButton onClick={() => change({...item,not:!item.not})} aria-pressed={!!item.not}>{item.not ? "Is not" : "Is"}</SurfaceButton>
          <Menu label="State" value={item.state} choose={(state) => change({...item,state})} options={options.find((o) => o.value === item.path)?.states ?? []} />
          <SurfaceButton aria-label={"Remove condition " + (i+1)} onClick={() => set(value.filter((_,j) => i!==j))}><Dismiss /></SurfaceButton>
        </div>
      </div>;
    })}
    {!options.length && <small>Add at least one local or nested state first.</small>}
  </div>;
}
