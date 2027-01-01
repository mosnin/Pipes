// Shared by the browser and the dependency-free MCP client. Recipes are data.
// Never dispatch a tool name from a file, a report, an error or a handoff.
import {countsFor} from "./metrics.mjs";
const versionKey = /^bp_[a-f0-9]{32}$/;
const reportKey = /^ev_[a-f0-9]{32}$/;
const fingerprint = /^[0-9a-f]{64}$/;
const object = v => !!v && typeof v === "object" && !Array.isArray(v);
const matches = (v, pattern) => typeof v === "string" && pattern.test(v);
const number = (v, lo, hi) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const probability = v => Number.isFinite(v) && v >= 0 && v <= 1;
const word = (s, length) => typeof s === "string" && s.trim().length && s.length <= length;
const list = (v, min, max, check) => Array.isArray(v) && number(v.length, min, max) && v.every(check);
const keys = (v, allowed) => object(v) && Object.keys(v).every(k => allowed.includes(k));
const mixOK = v => list(v, 3, 3, n => number(n, 0, 100)) && v[0] + v[1] + v[2] === 100;
const same = (a, b) => mixOK(a) && a.every((v, i) => b[i] === v);
const seedOK = n => number(n, 0, 4294967295);
const scheduleOK = (o,lo=24,hi=512) => keys(o,["trials","seed","objective"]) &&
  number(o.trials,lo,hi) && seedOK(o.seed) && ["balanced","latency","cost","reliability"].includes(o.objective);
const sameSchedule = (a,b) => a.seed===b.seed && a.objective===b.objective && a.trials===b.trials;
const nextSchedule = o => ({...o,seed:(o.seed+0x9e3779b9)>>>0});
const fromOK = f => keys(f,["version","report","expected"]) && matches(f.version,versionKey) &&
  matches(f.report,reportKey) && matches(f.expected,fingerprint);
const versionStates = ["draft","testing","published","retired"];
const known = ["previous_hold","regression","uncertain","miss","review","unchanged"];
const receipt = "fabric1.study-result.v1";
const schema = "fabric1.study.v1";
class Invalid extends Error {}
function requireThat(value, code = "invalid_reply") {
  if (!value) throw new Invalid(code);
}
function checkDesign(d, compose) {
  requireThat(keys(d, compose ? ["name","goal","wiring","policy"] :
    ["name","goal","depth","checks","systems","policy"]) && word(d.name,100) && word(d.goal,1200), "check_design");
  // Anonymous workflow IDs resolve to the latest version at write time. A
  // restartable recipe accepts only existing published component versions.
  const p = d.policy;
  if (p !== undefined) requireThat(keys(p,["parallelism","attempts","budgetMicros","deadlineMs","target"]) &&
    (p.parallelism === undefined || number(p.parallelism,1,32)) &&
    (p.attempts === undefined || number(p.attempts,1,4)) &&
    (p.budgetMicros === undefined || number(p.budgetMicros,0,1e12)) &&
    (p.deadlineMs === undefined || number(p.deadlineMs,1,2592000000)) &&
    (p.target === undefined || probability(p.target)), "check_policy");
  if (compose) {
    const wire = d.wiring;
    const id = (v, max=48) => word(v,max) && /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(v) && !Object.hasOwn(Object.prototype,v);
    const ports = a => a === undefined || (list(a,1,32,n=>id(n)) && new Set(a).size === a.length);
    requireThat(keys(wire,["parts","links"]) && list(wire.parts,1,16,
      part => keys(part,["id","version","label"]) && id(part.id,24) && matches(part.version,versionKey) &&
        (part.label===undefined || word(part.label,80))), "check_parts");
    const ids = new Set(wire.parts.map(t=>t.id));
    requireThat(ids.size===wire.parts.length && (wire.links===undefined || list(wire.links,0,96,
      l=>keys(l,["from","to","mode","send","receive"]) && ids.has(l.from) && ids.has(l.to) && l.from!==l.to &&
        (l.mode===undefined || l.mode==="results" || l.mode==="wait") && ports(l.send) && ports(l.receive))), "check_links");
  } else {
    requireThat((d.depth===undefined || number(d.depth,0,3)) &&
      (d.checks===undefined || (list(d.checks,1,12,t=>word(t,240)) && new Set(d.checks).size===d.checks.length)) &&
      (d.systems===undefined || (list(d.systems,0,6,t=>matches(t,versionKey)) && new Set(d.systems).size===d.systems.length)), "check_checks_and_components");
  }
}

function parse(input) {
  requireThat(keys(input,["format","source","mix","shift","options","comparisons"]) && input.format===schema, "check_study_format");
  const {source:s, mix, shift, options:o} = input;
  requireThat(mixOK(mix) && number(shift,0,100) && (input.comparisons===undefined||number(input.comparisons,2,64)), "check_operating_range");
  requireThat(object(s), "check_source");
  if (s.report !== undefined) {
    requireThat(keys(s,["report","version","expected","target","schedule","from"]) &&
      (s.target===undefined || probability(s.target)) &&
      (s.schedule===undefined || scheduleOK(s.schedule)) &&
      (s.from===undefined || (fromOK(s.from) && s.schedule!==undefined && s.target!==undefined)) &&
      o===undefined && matches(s.report,reportKey) &&
      matches(s.version,versionKey) && (s.expected===undefined || matches(s.expected,fingerprint)), "check_report_and_version");
    return "report";
  }
  requireThat(scheduleOK(o,48,384), "check_trial_settings");
  if (s.version !== undefined) {
    requireThat(keys(s,["version","target"]) && matches(s.version,versionKey) && (s.target===undefined||probability(s.target)), "check_version");
    return "version";
  }
  const mode = s.assembly!==undefined ? "assembly" : "design";
  requireThat(keys(s,[mode]), "check_source");
  checkDesign(s[mode],mode==="assembly");
  return mode;
}

export function planStudy(input, draft = false) {
  try {
    const mode = parse(input);
    const calls = mode==="report" ? [] : mode==="design" ? ["design_system"] :
      mode==="assembly" ? ["draft_system","evaluate_system"] : ["evaluate_system"];
    calls.push("get_evaluation");
    if (draft===true) calls.push("refine_system","get_evaluation");
    return {mode, maximum:calls.length, calls};
  } catch (e) {
    return {error:e instanceof Invalid ? e.message : "invalid_study", maximum:0, calls:[]};
  }
}

function boundary(x, paths, {mix,shift,target}) {
  requireThat(object(x) && number(x.path,1,paths) && probability(x.atCenter) && probability(x.least) &&
    x.least <= x.atCenter + 1e-12 && mixOK(x.mix) && (x.shiftLimit===null || number(x.shiftLimit,0,100)) &&
    number(x.supported,0,paths) && number(x.missed,0,paths-x.supported));
  // All paths pass iff even the binding path clears the target.
  // A reported counterexample must itself be inside the agreed region.
  const moved=x.mix.reduce((v,w,i)=>v+Math.abs(w-mix[i]),0)/2;
  const all=x.supported===paths;
  requireThat(moved<=shift && (x.least>=target)===all &&
    (x.atCenter>=target)===(x.shiftLimit!==null) &&
    (x.shiftLimit!==null && x.shiftLimit>=shift)===all,"inconsistent_boundary");
  return {path:x.path, bound:x.least, mix:x.mix, limit:x.shiftLimit};
}

/** Require a positive statement of every condition. Ignore all suggested
 * operations except an exact echo of the approved immutable identifiers. */
function readEvidence(data, request) {
  const {source,mix,shift} = request;
  requireThat(data.engine==="fabric1.operating-mix.v1" && data.report===source.report && data.source===source.version &&
    same(data.mix,mix) && data.shift===shift && data.comparisons===request.comparisons && matches(data.expected,fingerprint), "different_evidence");
  if (source.expected) requireThat(source.expected===data.expected, "different_evidence");
  const {paths,trials,cells,gains,losses,target,verdict,state,schedule,versionState} = data;
  requireThat(versionStates.includes(versionState) && scheduleOK(schedule));
  if(source.schedule)requireThat(sameSchedule(source.schedule,schedule),"different_evaluation");
  if(source.target!==undefined)requireThat(source.target===target,"different_target");
  if(source.from)requireThat(fromOK(data.from) && data.from.version===source.from.version &&
    data.from.report===source.from.report && data.from.expected===source.from.expected,"different_lineage");
  requireThat(number(paths,1,32) && number(trials,96,256) && data.perCell===trials &&
    (cells===3*paths || cells===6*paths) && number(gains,0,trials*3*paths) &&
    number(losses,0,trials*3*paths-gains) && probability(target) && known.includes(verdict));
  const a=boundary(data.current,paths,data), b=boundary(data.proposed,paths,data);
  const supported = state==="supported" && data.proposed.supported===paths && b.bound>=target &&
    b.limit!==null && b.limit>=shift;
  requireThat(state===(data.proposed.missed ? "miss" : data.proposed.supported===paths ? "supported" : "uncertain"));
  if (verdict==="review" || verdict==="unchanged") {
    requireThat(supported && losses===0, "inconsistent_decision");
    if (verdict==="unchanged") requireThat(cells===3*paths && gains===0 && a.bound===b.bound &&
      a.path===b.path && same(a.mix,b.mix) && a.limit===b.limit && data.current.atCenter===data.proposed.atCenter);
    else {
      const proposal=data.proposal;
      requireThat(cells===6*paths && keys(proposal,["report","stress"]) && proposal.report===source.report &&
        keys(proposal.stress,["mix","shift","expected","comparisons"]) && proposal.stress.comparisons===request.comparisons && proposal.stress.expected===data.expected &&
        same(proposal.stress.mix,mix) && proposal.stress.shift===shift,"inconsistent_proposal");
    }
  }
  return {version:source.version,report:source.report,expected:data.expected,verdict,paths,target,trials,versionState,schedule,
    current:a, proposed:b, gains, losses};
}

/** The caller grants drafting separately. The optional stopAfter limit can
 * pause a run after a completed step. Never retry a remote write in a loop.
 * A lost response gets an exact input checkpoint for a later, explicit retry. */
export async function runStudy(raw, send, options = {}) {
  const draft = options.draft === true;
  const capture=options.capture===true;
  const plan = planStudy(raw,draft);
  const steps = [];
  const cap = options.stopAfter ?? plan.maximum;
  if (plan.error || !number(cap,1,5)) return {format:receipt,status:"invalid",reason:plan.error??"check_call_limit",steps};
  const input = structuredClone(raw);
  const {mix,shift,source:s} = input;
  const range = {mix,shift,...(input.comparisons?{comparisons:input.comparisons}:{})};
  const requested=s.design?.policy?.target??s.assembly?.policy?.target??s.target;
  const limits=requested===undefined?{}:{target:requested};
  let next = s.version ? input : undefined;
  let initial;
  let warningCount = 0;
  let active;
  const end=(status,extra={})=>({format:receipt,status,steps,...range,
    ...(warningCount?{warningCount}:{}), ...(initial?{initial}:{}), ...extra});
  const point = (version,report,gate={}) => ({format:schema,source:{version,report,...limits,...gate},...range});
  const call = async (tool,args) => {
    requireThat(plan.calls[steps.length]===tool && steps.length<cap,"call_limit");
    if (options.signal?.aborted) throw new Invalid("interrupted");
    active = {tool,ok:false};
    steps.push(active);
    const started=capture?performance.now():0;
    let result;
    try {result=await send(tool,structuredClone(args));}
    finally{if(capture)active.elapsedMs=Math.max(0,Math.round(performance.now()-started));}
    requireThat(object(result) && !result.isError,"request_refused");
    return structuredClone(result);
  };
  const done = () => {
    active.ok = true;
    active = undefined;
    if (options.onCheckpoint && next) options.onCheckpoint(structuredClone(next),steps.length);
  };
  const pause = () => steps.length>=cap || options.signal?.aborted;
  const decision = async request => {
    const data=await call("get_evaluation",{report:request.source.report,stress:capture?{...range,counts:true}:range});
    const reading=readEvidence(data,request);
    if(capture){
      try{reading.counts=countsFor(data.counts,{...reading,cells:data.cells},range);}
      catch{throw new Invalid("check_study_counts");}
    }
    return reading;
  };
  try {
    if (options.signal?.aborted) throw new Invalid("interrupted");
    if (s.design) {
      const r=await call("design_system",{...s.design,...input.options});
      requireThat(matches(r.version,versionKey) && matches(r.report,reportKey) &&
        versionStates.includes(r.state) && Array.isArray(r.warnings));
      warningCount=r.warnings.length;
      next=point(r.version,r.report,{schedule:nextSchedule(input.options)});
      done();
      if (r.state==="retired") return end("held",{reason:"retired_source",record:next});
    } else if (s.assembly) {
      const r=await call("draft_system",s.assembly);
      requireThat(matches(r.version,versionKey) && versionStates.includes(r.state));
      next={format:schema,source:{version:r.version,...limits},options:input.options,...range};
      done();
      if (r.state==="retired") return end("held",{reason:"retired_source",record:next});
    }
    if (pause()) return end("paused",{resume:next});
    if (!next.source.report) {
      const {version}=next.source;
      const r=await call("evaluate_system",{version,...next.options,rounds:8});
      requireThat(matches(r.id,reportKey) && r.version===version && r.trials===next.options.trials &&
        r.objective===next.options.objective, "different_evaluation");
      next=point(version,r.id,{schedule:next.options});
      done();
    }
    if (pause()) return end("paused",{resume:next});
    initial=await decision(next);
    next=point(initial.version,initial.report,{expected:initial.expected,schedule:initial.schedule,
      target:initial.target,...(s.from?{from:s.from}:{})});
    done();
    if (initial.versionState==="retired") return end("held",{reason:"retired_source",record:next});
    if (s.from && initial.versionState!=="draft") return end("held",{reason:"not_a_draft",record:next});
    if (s.from && initial.verdict!=="unchanged") return end("held",{reason:"fresh_range",record:next});
    if (initial.verdict==="unchanged") return end("current");
    if (initial.verdict!=="review") return end("held",{reason:initial.verdict});
    if (!draft || steps.length+2>cap || pause()) return end("proposal",{resume:next});
    // Reconstruct from verified fields, never forward response-provided options.
    const r=await call("refine_system",{report:initial.report,stress:{...range,expected:initial.expected}});
    requireThat(matches(r.version,versionKey) && r.version!==initial.version && object(r.evaluation) &&
      r.evaluation.version===r.version && matches(r.evaluation.id,reportKey) && r.evaluation.id!==initial.report &&
      versionStates.includes(r.state), "different_draft");
    const gate={target:initial.target,schedule:nextSchedule(initial.schedule),
      from:{version:initial.version,report:initial.report,expected:initial.expected}};
    next=point(r.version,r.evaluation.id,gate);
    done();
    if (r.state!=="draft") return end("held",{reason:"not_a_draft",record:next});
    const fresh=r.evaluation;
    if (fresh.verdict!=="review" || fresh.regressions!==0 || !probability(fresh.lower) ||
      fresh.lower<initial.target || !number(fresh.trials,24,512) || !number(fresh.passed,1,fresh.trials) ||
      fresh.lower>fresh.passed/fresh.trials+1e-12 ||
      fresh.trials!==initial.schedule.trials ||
      ((initial.paths>1 || fresh.heldPaths!==undefined) && fresh.heldPaths!==0))
      return end("held",{reason:"fresh_holdout",record:next});
    if (pause()) return end("paused",{resume:next});
    const confirmation=await decision(next);
    requireThat(confirmation.target===initial.target && confirmation.paths===initial.paths &&
      confirmation.trials===initial.trials && confirmation.expected!==initial.expected,"different_target");
    if(capture)requireThat(initial.counts.policies[1].every((v,i)=>v===confirmation.counts.policies[0][i]),
      "different_evaluation");
    next=point(confirmation.version,confirmation.report,{...gate,expected:confirmation.expected});
    done();
    if (confirmation.versionState!=="draft") return end("held",{reason:"not_a_draft",confirmation});
    if (confirmation.verdict!=="unchanged") return end("held",{reason:"fresh_range",confirmation});
    return end("confirmed",{confirmation});
  } catch (err) {
    const reason = err instanceof Invalid ? err.message :
      ["rate_limited","outside_profile","check_workspace_and_grant","request_refused"].includes(err?.message) ?
        err.message : "interrupted";
    // Do not echo server text, credentials, arbitrary arguments or a private goal.
    // Initial design/assembly requests must be retried from the original file.
    const retry = reason==="rate_limited" && number(err.retryAfterSeconds,1,86400) ? err.retryAfterSeconds : 0;
    return end("stopped",{reason,...(retry?{retryAfterSeconds:retry}:{}),...(next?{resume:next}:{})});
  }
}

export function toolOutput(response) {
  requireThat(object(response) && !response.isError,"request_refused");
  if (object(response.structuredContent)) return response.structuredContent;
  const parts=response.content;
  if (Array.isArray(parts) && parts.length===1 && parts[0]?.type==="text" && typeof parts[0].text==="string") {
    let value;
    try { value=JSON.parse(parts[0].text); } catch { throw new Invalid("invalid_reply"); }
    if (object(value)) return value;
  }
  throw new Invalid("invalid_reply");
}
