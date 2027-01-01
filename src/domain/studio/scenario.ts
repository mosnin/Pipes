import { parseUnit, sameUnit } from "@/domain/dynamics/units";
import { simulate, type Sampler } from "@/domain/dynamics/simulate";
import type { Assembly } from "./assemble";
import { BOUNDS, fail, join, scenarioSchema, type Book, type Command, type Scenario } from "./format";
import { advance, availability, matches, type Network } from "./protocol";

export const EVENT_LIMIT = 2048;
export type Attempt = {
  time:number; step:number; command:number; event:string; result:"fired"|"blocked"|"unavailable";
  observation?:number; threshold?:number;
};
export type CoupledRun = {
  id:string; attempts:Attempt[]; missed:number[];
  violations:{rule:string; step:number; time:number; attempt:number}[];
  final:Record<string,string>; active:number; fired:number; blocked:number; ok:boolean;
};

export function scenario(a:Assembly, id:string) {
  return a.book.scenarios?.find((s) => s.id === id) ?? fail("Unknown scenario " + id + ".");
}

export function setScenario(a:Assembly, input:unknown, replace?:string):Book {
  const data = scenarioSchema.safeParse(input);
  if (!data.success) fail("Invalid scenario · " + data.error.issues.slice(0,3).map((s) => s.path.join(".") + " " + s.message).join(". "));
  const book = structuredClone(a.book), entries = book.scenarios ??= [];
  const index = entries.findIndex((s) => s.id === (replace ?? data.data.id));
  if (replace && index < 0) fail("The scenario to replace no longer exists.");
  if (index < 0) entries.push(data.data);
  else entries[index] = data.data;
  return book;
}

function checkedEvent(network:Network, cmd:Command) {
  return network.actions.find((a) => a.id === cmd.event) ?? fail("Scenario event " + cmd.event + " is unavailable.");
}

function parameterUnit(a:Assembly, path:string) {
  const part = a.variables.get(path)?.part;
  if (!part || part.kind === "cloud") fail("Unknown observed variable " + path + ".");
  return part.unit ?? "";
}

// A controller can run on a fixed clock independent of solver refinement.
// Refuse a fractional ratio so no time drift accumulates between clocks.
export function controlStride(a:Assembly,spec:Scenario,dt:number) {
  if (spec.period===undefined) return 1;
  const ratio=spec.period/dt, n=Math.round(ratio);
  const {start,stop}=a.book.time;
  if (!Number.isSafeInteger(n) || n<1 || Math.abs(ratio-n)>1e-8 || Math.round((stop-start)/dt)%n!==0)
    fail("The controller period must be a whole number of solver steps and divide the simulated interval.");
  return n;
}

export function validateScenarios(a:Assembly) {
  if (!a.book.scenarios?.length) return;
  const net = a.network ?? fail("A scenario needs a state machine.");
  const ids = new Set<string>(), reserved = new Set<string>();
  const {start,stop} = a.book.time;
  for (const s of a.scopes.values()) for (const r of s.definition.reservations ?? []) {
    if (typeof r.own === "string") reserved.add(join(s.path,r.own));
  }
  for (const spec of a.book.scenarios) {
    if (ids.has(spec.id)) fail("Duplicate scenario " + spec.id + ".");
    ids.add(spec.id);
    controlStride(a,spec,a.book.time.dt);
    const owners = new Map<string,string>(), pairs = new Set<string>();
    for (const {machine,state,parameter} of spec.couplings) {
      const r = net.regions.find((r) => r.path === machine);
      if (r?.counter) fail("An event counter cannot set a scenario parameter.");
      if (r?.rotation) fail("A passive service cycle cannot set a scenario parameter.");
      if (!r?.byId.has(state)) fail(spec.name + " has no state " + state + " at " + (machine || "root") + ".");
      if (!a.controls.has(parameter)) fail("Adjust a free parameter instead of " + parameter + ".");
      if (reserved.has(parameter)) fail("Keep the reservation at " + parameter + " fixed for the run.");
      if (owners.has(parameter) && owners.get(parameter) !== machine) fail("Only one machine can drive " + parameter + ".");
      if (pairs.has(parameter + "/" + state)) fail("Duplicate level for " + parameter + " in " + state + ".");
      owners.set(parameter,machine);
      pairs.add(parameter + "/" + state);
    }
    for (const cmd of spec.commands) {
      const event = checkedEvent(net,cmd);
      if (event.external && cmd.expect === "block") fail("External events cannot be blocked by an interlock.");
      if ("at" in cmd) {
        if (cmd.at < start || cmd.at > stop) fail(cmd.event + " is outside the simulated interval.");
      } else if ("after" in cmd) {
        const origin=spec.commands.findIndex((c) => c.event===cmd.after.event);
        if (origin<0 || origin>=spec.commands.indexOf(cmd)) fail("Choose an earlier trigger event for " + cmd.event + ".");
        if (cmd.after.delay > stop-start) fail("Use a shorter event delay.");
      } else {
        const from = cmd.from ?? start, until = cmd.until ?? stop;
        if (from < start || until > stop || from > until) fail("Choose an observation window inside the simulated interval.");
        const source = parameterUnit(a,cmd.when.path);
        const target = cmd.when.threshold;
        if (typeof target !== "string") continue;
        if (!a.controls.has(target)) fail("Use an adjustable threshold for " + cmd.event + ".");
        const dest = parameterUnit(a,target);
        if (source !== dest) {
          const left = parseUnit(source), right = parseUnit(dest);
          if (!left || !right || !sameUnit(left,right)) fail("Threshold units differ at " + cmd.event + ".");
        }
      }
    }
  }
}

/**
 * Discrete events and continuous integration share a sample clock.
 * Sensors observe one snapshot before commands at that time. Commands are
 * considered in list order. A joint event is indivisible. The resulting
 * mode outputs are held through every integrator stage. Even a forbidden
 * intermediate mode that disappears in the same sample is recorded.
 */
/** Generate requests for a supervisory design. This private mode can
 * withhold a controllable event, never enable a missing transition. It
 * supplies only the requested trace. Evaluation always uses the ordinary
 * controller with the actual interlocks of the proposed model. */
export function requestedTrace(a:Assembly,spec:Scenario) {
  if(a.work>BOUNDS.samples) fail("Reduce the model before synthesizing scenario requirements.");
  const graph=a.root.graph, dt=graph.time.dt;
  const active=makeController(a,spec,dt,{},true);
  const run=simulate(graph,{dt,overrides:active.initial,sampledForcing:a.book.sampledForcing,
    sample:active.sample,sensors:active.sensors});
  if(!run.ok) fail("Could not reconstruct the requests for "+spec.id+". Check the simulation.");
  return active.finish();
}

export function controller(a:Assembly, spec:Scenario, dt:number, settings:Record<string,number> = {}) {
  return makeController(a,spec,dt,settings,false);
}

function makeController(a:Assembly,spec:Scenario,dt:number,settings:Record<string,number>,request:boolean) {
  const n=a.network ?? fail("A scenario needs a state machine.");
  const {start} = a.book.time;
  const stride=controlStride(a,spec,dt);
  const delay=(duration:number)=>stride*Math.ceil(duration/(stride*dt)-1e-8);
  const tick = (time:number) => delay(time-start);
  const bindings = spec.couplings.map(({machine,state,parameter,value}) => {
    const region=n.regions.find((r) => r.path === machine)!;
    return {region:region.index,mode:region.byId.get(state)!,parameter,value};
  });
  // The stepper initializes delay stocks with the initial mode. Reapply
  // the scenario-independent setting on exit from an override.
  const defaults = Object.fromEntries(bindings.map(({parameter}) =>
    [parameter,settings[parameter] ?? a.controls.get(parameter)!]));
  let state = n.initial;
  function levels() {
    const current:Record<string,number>={...defaults};
    for (const b of bindings) if (state[b.region]===b.mode) current[b.parameter]=b.value;
    return current;
  }
  let inputs = { values:levels() };
  const initial = inputs.values;
  const watches = spec.commands.map((command,index) => {
    const action=checkedEvent(n,command);
    const cost=1+action.when.length+action.moves.reduce((s,m) => s+1+Math.max(0,...[...m.edges.values()].map((e) => e.when.length)),0) +
      action.blocks.reduce((s,b) => s+1+b.length,0);
    const begin = "at" in command ? tick(command.at) : "when" in command ? tick(command.from ?? start) : 0;
    const end = "at" in command ? begin : "when" in command && command.until !== undefined ? Math.floor((command.until-start)/dt+1e-8) : Infinity;
    return {command,index,action,cost,begin,end,
      latched:false,hits:0,mismatches:0};
  });
  const safety = new Set(n.rules.filter((r) => r.kind==="forbid"));
  const attempts:Attempt[] = [], violations:CoupledRun["violations"] = [];
  const firstFire=new Map<string,number>();
  // For a repeating follow-up use the earliest source position at each tick.
  // Only earlier commands are eligible. Simultaneous firings coalesce and
  // a follow-up cannot schedule itself. Space is bounded by EVENT_LIMIT.
  const firings=new Map<string,Map<number,number>>();
  let work=0, fired=0, blocked=0;
  function charge(count:number) {
    work+=count;
    if (work>8_000_000) fail("The scenario has too many condition checks. Shorten the horizon or split its commands.");
  }
  function inspect(time:number, step:number) {
    for (const r of safety) {
      charge(1+r.when.length);
      if (matches(state,r.when)) {
        violations.push({rule:r.id,step,time,attempt:attempts.length-1});
        safety.delete(r);
      }
    }
  }
  inspect(start,0);
  const sample:Sampler = (time,step,observe) => {
    if (step%stride) return inputs;
    let snapshot:Readonly<Record<string,number>>|undefined;
    const before=inputs;
    charge(watches.length);
    for (const w of watches) {
      if (step<w.begin || step>w.end) continue;
      const cmd=w.command;
      let observation:number|undefined, threshold:number|undefined;
      if ("after" in cmd) {
        const due=step-delay(cmd.after.delay);
        if (cmd.after.each) {
          const origin=firings.get(cmd.after.event)?.get(due);
          if (origin===undefined || origin>=w.index) continue;
        } else {
          const cause=firstFire.get(cmd.after.event);
          if (w.hits || cause===undefined || due<cause) continue;
        }
      }
      if ("when" in cmd) {
        if (w.hits && !cmd.repeat) continue;
        snapshot ??= observe(before).values;
        observation=snapshot[cmd.when.path];
        threshold=typeof cmd.when.threshold==="number" ? cmd.when.threshold : snapshot[cmd.when.threshold];
        if (!Number.isFinite(observation) || !Number.isFinite(threshold)) fail("Non-finite reading for " + cmd.event + ".");
        const ready=cmd.when.op==="gte" ? observation>=threshold : observation<=threshold;
        if (!ready) { w.latched=false; continue; }
        if (w.latched) continue;
      }
      charge(w.cost);
      const enabled = availability(state,w.action);
      const result=request && cmd.expect==="block" && !w.action.external && enabled==="enabled" ? "blocked" : enabled;
      // A monitor waits for the right source mode. A timed command always
      // records an attempt, including an invalid source or unmet guard.
      if (result==="unavailable" && "when" in cmd) continue;
      if (attempts.length>=EVENT_LIMIT) fail("More than " + EVENT_LIMIT + " event attempts. Add hysteresis or shorten the scenario.");
      w.hits++;
      w.latched=true;
      if (cmd.expect === "fire" && result!=="enabled" || cmd.expect==="block" && result!=="blocked") w.mismatches++;
      attempts.push({ time,step,command:w.index,event:cmd.event,result:result==="enabled" ? "fired" : result,
        ...(observation===undefined ? {} : {observation,threshold}) });
      if (result==="enabled") {
        if(w.action.counters) charge(w.action.counters.length);
        if(w.action.rotations) for(const r of w.action.rotations) charge(r.cost);
        fired++;
        if (!firstFire.has(cmd.event)) firstFire.set(cmd.event,step);
        let log=firings.get(cmd.event);
        if (!log) firings.set(cmd.event,log=new Map());
        if (!log.has(step)) log.set(step,w.index);
        state=advance(state,w.action);
        inspect(time,step);
        inputs={ values:levels() };
      } else if (result==="blocked") blocked++;
    }
    return inputs;
  };
  function finish():CoupledRun {
    const required=watches.filter((w) => w.command.expect!=="observe");
    const missed=required.filter((w) => !w.hits || w.mismatches).map((w) => w.index);
    const final=Object.fromEntries(n.regions.map((r) => [r.path,r.states[state[r.index]].id]));
    return { id:spec.id,attempts,missed,violations,final,active:required.length,fired,blocked,ok:!missed.length && !violations.length };
  }
  const sensors=[...new Set(spec.commands.flatMap(c=>"when" in c ?
    [c.when.path,...(typeof c.when.threshold==="string"?[c.when.threshold]:[])] : []))];
  return {initial,sample,finish,sensors};
}
