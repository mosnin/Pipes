import { assemble, type Assembly } from "./assemble";
import { editDefinition } from "./editing";
import { fail, type Book, type Protocol } from "./format";
import { matches, type Rule } from "./protocol";
import { compileControls, explore, type Exploration, type Step } from "./states";

export const PROGRESS_WORK = 24_000_000;
/** A decision applies to a particular event in a complete system state.
 * Keep it distinct from the event's intrinsic external/controlled status. */
export type Obligations = { keep:ReadonlySet<Step>; cut:ReadonlySet<Step> };
export type ProgressGame = {
  rule: Rule;
  rank: Int32Array;
  removed: Int32Array;
  target: Uint8Array;
  hazard: Uint8Array;
  mandatory: Int32Array;
  obligations?: Obligations;
  passes: number;
  work: number;
  winning: number;
  preference: Preference;
  detours?: ReturnType<typeof widen>;
};
type Unknown = { status:"unknown"; rule: Rule; reason:string; work:number; passes:number };
const isExternal = (g: Exploration, e: Step) => g.network.actions[e.action].external;
function validObligations(g:Exploration,b?:Obligations) {
  if(!b) return true;
  const all=new Set(g.edges);
  for(const e of b.keep) if(!all.has(e) || b.cut.has(e)) return false;
  for(const e of b.cut) if(!all.has(e) || isExternal(g,e)) return false;
  return true;
}
export const required = (g:Exploration,e:Step,b?:Obligations)=>isExternal(g,e) || !!b?.keep.has(e);
export const targets = (g: Exploration) => g.network.rules.filter(r=>r.kind!=="forbid");

/** Preserve detours where possible. Edges to or from a checkpoint already
 * remain available, so only the induced off-target DAG matters here.
 * Try every other edge in source order, rejecting one exactly when it would
 * complete a cycle. This is inclusion-maximal for this starting strategy
 * if the scan finishes, with no global minimum claim. After a bounded
 * prefix we can still certify the result by recomputing longest distances.
 * No auxiliary graph is built for the common all-descending case. */
const WIDEN_WORK = 4_000_000;
export type Preference = "preserve" | "direct";

function widen(g:Exploration,rank:Int32Array,budget:number,b?:Obligations) {
  const n=rank.length;
  const additions=new Set<Step>();
  const visited=new Int32Array(n);
  const stack:number[]=[];
  const ordered=(e:Step)=>!b?.cut.has(e) && rank[e.to]>=0 && (rank[e.to]<rank[e.from] || additions.has(e));
  let work=0,run=0,complete=true;
  scan: for(const e of g.edges) {
    if(b?.cut.has(e) || rank[e.from]<=0 || rank[e.to]<rank[e.from] || e.to===e.from) continue;
    // An existing path back to this state would let the scheduler loop.
    run++;
    stack.length=0;
    visited[e.to]=run;
    stack.push(e.to);
    while(stack.length) {
      const u=stack.pop()!;
      for(const arc of g.nodes[u].out) {
        if(++work>budget) {complete=false; break scan;}
        if(!ordered(arc) || rank[arc.to]===0 || visited[arc.to]===run) continue;
        if(arc.to===e.from) continue scan;
        visited[arc.to]=run;
        stack.push(arc.to);
      }
    }
    additions.add(e);
  }
  if(additions.size) {
    // A reverse topological visit, from all targets. The last successor
    // removed from the worklist gives the exact longest remaining wait.
    const degree=new Int32Array(n), next=new Int32Array(n).fill(-1), queue:number[]=[];
    for(let i=0;i<n;i++) {
      if(rank[i]===0) { next[i]=0; queue.push(i); }
      if(rank[i]>0) for(const e of g.nodes[i].out) if(ordered(e)) degree[i]++;
    }
    for(const v of queue) for(const e of g.nodes[v].incoming) {
      const u=e.from;
      if(rank[u]>0 && ordered(e) && --degree[u]===0) {
        next[u]=next[v]+1;
        queue.push(u);
      }
    }
    if(rank.some((r,i)=>r>=0 && next[i]<0)) fail("Could not verify the restored choices.");
    rank.set(next);
  }
  return {complete,work,added:additions.size};
}

/**
 * Büchi game with a supervisor choosing a nonempty set of permitted events.
 * The scheduler may take any of them. It may choose every external event
 * and every mandated control. Other controls can all be disabled if a
 * mandatory move exists. A forced block is unavailable even as a detour.
 * Marked terminal states end a play. Only a terminal at the target wins.
 *
 * Repeatedly attract to the target states that can stay in the current
 * region. Each reverse pass is FIFO, counting only compulsory successors
 * where they exist. After convergence, ranks measure worst remaining steps
 * under the descending policy. Removed layers certify the dual obstruction.
 */
export function solveProgress(g: Exploration, id: string, limit = PROGRESS_WORK, preference:Preference="preserve",
  obligations?:Obligations): ProgressGame | Unknown {
  const rule=targets(g).find(r=>r.id===id) ?? fail("Choose a positive state rule for the checkpoint.");
  let passes=0, work=0;
  const unknown=(reason:string):Unknown=>({status:"unknown",rule,reason,work,passes});
  if(!validObligations(g,obligations)) fail("Inconsistent requirements or attempted block of an external event.");
  if(!g.complete) return unknown("A complete state search is required. Check the state and property limits.");
  const n=g.nodes.length, forbidden=g.network.rules.filter(r=>r.kind==="forbid");
  const removed=new Int32Array(n).fill(-1), rank=new Int32Array(n);
  const target=new Uint8Array(n), hazard=new Uint8Array(n), mandatory=new Int32Array(n);
  let left=n;
  for(let i=0;i<n;i++) {
    const s=g.nodes[i];
    if(matches(s.state,rule.when)) target[i]=1;
    if(forbidden.some(r=>matches(s.state,r.when))) {
      hazard[i]=1;
      removed[i]=0;
      left--;
    }
    for(const e of s.out) if(required(g,e,obligations)) mandatory[i]++;
  }
  const passCost=3*n+2*g.edges.length;
  for(;;) {
    if(work+passCost>limit) return unknown("Reached the progress search limit. Split the model before proposing controls.");
    work+=passCost;
    passes++;
    const queue:number[]=[];
    const pending=mandatory.slice();
    rank.fill(-1);
    for(let i=0;i<n;i++){
      if(removed[i]!==-1 || !target[i]) continue;
      const s=g.nodes[i];
      const stays=mandatory[i] ? !s.out.some(e=>required(g,e,obligations) && removed[e.to]!==-1)
        : s.terminal || s.out.some(e=>!obligations?.cut.has(e) && removed[e.to]===-1);
      if(stays) {
        rank[i]=0;
        queue.push(i);
      }
    }
    for(const v of queue) for(const e of g.nodes[v].incoming) {
      const u=e.from;
      if(rank[u]!==-1 || removed[u]!==-1) continue;
      if(obligations?.cut.has(e)) continue;
      if(mandatory[u] && (!required(g,e,obligations) || --pending[u]!==0)) continue;
      // A target unable to stay in the prior region cannot be admitted here.
      rank[u]=rank[v]+1;
      queue.push(u);
    }
    if(queue.length===left) break;
    for(let i=0;i<n;i++) if(removed[i]===-1 && rank[i]<0) removed[i]=passes;
    left=queue.length;
    if(!left) break;
  }
  const detours=preference==="preserve" ? widen(g,rank,WIDEN_WORK,obligations) : undefined;
  return {rule,rank,removed,target,hazard,mandatory,obligations,passes,work,winning:left,preference,detours};
}

/** All controlled events with a strictly lower rank are retained off
 * target. At a checkpoint the next round may start anywhere still winning. */
export function retains(p:ProgressGame, e:Step) {
  const r=p.rank[e.from], s=p.rank[e.to];
  return !p.obligations?.cut.has(e) && r>=0 && s>=0 && (r===0 || s<r);
}
export function obstructs(p:ProgressGame,e:Step) {
  const before=p.removed[e.from], after=p.removed[e.to];
  return !p.obligations?.cut.has(e) && before>0 && after>=0 && (p.target[e.from] ? after<before : after<=before);
}

/** A local, linear certificate check, independent of the fixed point.
 * Winning paths cannot avoid a checkpoint forever. Outside the winning
 * region the scheduler can stay outside, decreasing a finite layer number
 * whenever it leaves a checkpoint. Layer zero is a safety violation. */
export function validPartition(g:Exploration,rule:Rule,rank:Int32Array,removed:Int32Array,obligations?:Obligations) {
  if(!validObligations(g,obligations)) return false;
  const n=g.nodes.length;
  if(!g.complete || rank.length!==n || removed.length!==n || rule.kind==="forbid") return false;
  const danger=g.network.rules.filter(r=>r.kind==="forbid");
  for(let i=0;i<n;i++) {
    const s=g.nodes[i], goal=matches(s.state,rule.when), level=rank[i], loss=removed[i];
    const bad=danger.some(r=>matches(s.state,r.when));
    const available=obligations ? s.out.filter(e=>!obligations.cut.has(e)) : s.out;
    const ext=available.filter(e=>required(g,e,obligations));
    if(level>=0) {
      if(bad || loss!==-1 || (level===0)!==goal || level>=n) return false;
      const lower=(e:Step)=>rank[e.to]>=0 && (goal || rank[e.to]<level);
      if(level>0 && !available.some(e=>rank[e.to]===level-1)) return false;
      if(!ext.every(lower) || (!s.terminal && !available.some(lower)) || (s.terminal && !goal)) return false;
    } else {
      if(level!==-1 || loss<0 || loss>n || (loss===0)!==bad) return false;
      if(bad) continue;
      if(s.terminal && goal) return false;
      const worse=(e:Step)=>removed[e.to]>=0 && removed[e.to]<=loss-(goal?1:0);
      if(ext.length ? !ext.some(worse) : !available.every(worse)) return false;
    }
  }
  return true;
}

export type ProgressPath = { start:number; moves:Step[]; end:number; repeats?:number;
  stop:"checkpoint"|"cycle"|"violation"|"deadlock"|"terminal" };

/** One critical path under the policy, or a scheduler strategy illustrated
 * against one choice of controlled events. The full proof is the partition. */
export function progressTrace(g:Exploration,p:ProgressGame,start=0): ProgressPath {
  if(!g.nodes[start]) fail("Choose a state in the original search.");
  const moves:Step[]=[], seen=new Map<number,number>();
  const winning=p.rank[start]>=0;
  let end=start;
  for(;;) {
    if(winning && p.target[end] && moves.length) return {start,moves,end,stop:"checkpoint"};
    if(seen.has(end)) return {start,moves,end,stop:"cycle",repeats:seen.get(end)};
    const s=g.nodes[end];
    if(p.hazard[end]) return {start,moves,end,stop:"violation"};
    if(!s.out.length || p.obligations && s.out.every(e=>p.obligations!.cut.has(e))) return {start,moves,end,stop:s.terminal?"terminal":"deadlock"};
    seen.set(end,moves.length);
    let pick:Step|undefined;
    for(const e of s.out) {
      if(winning) {
        if(retains(p,e) && (!pick || p.rank[e.to]>p.rank[pick.to])) pick=e;
      } else if((!p.mandatory[end] || required(g,e,p.obligations)) && obstructs(p,e) &&
        (!pick || p.removed[e.to]<p.removed[pick.to])) pick=e;
    }
    if(!pick) fail("The progress certificate has no valid continuation.");
    moves.push(pick);
    end=pick.to;
  }
}

function projection(g:Exploration,p:ProgressGame) {
  const reachable=new Set([0]);
  let cuts=0, kept=0, external=0, returns=0, returnStart=0, checkpoints=0, maxWait=0;
  for(const i of reachable) {
    if(p.target[i]) checkpoints++;
    maxWait=Math.max(maxWait,p.rank[i]);
    for(const e of g.nodes[i].out) {
      if(!retains(p,e)) {cuts++; continue;}
      if(p.target[i] && p.rank[e.to]+1>returns) {returns=p.rank[e.to]+1; returnStart=i;}
      if(isExternal(g,e)) external++;
      kept++;
      reachable.add(e.to);
    }
  }
  return {reachable,cuts,kept,external,returns,returnStart,checkpoints,maxWait};
}

function draft(a:Assembly,g:Exploration,p:ProgressGame,blocks:Protocol["blocks"]) {
  const prior=a.root.definition.protocol;
  const rules=[...prior?.rules ?? []];
  let checkpoint=p.rule.id;
  if(p.rule.kind!=="recur") {
    checkpoint="checkpoint";
    for(let n=2;rules.some(r=>r.id===checkpoint);n++) checkpoint="checkpoint"+n;
    rules.push({id:checkpoint,name:("Return to "+p.rule.name).slice(0,120),kind:"recur",
      when:p.rule.when.map(t=>{
        const r=g.network.regions[t.region];
        return {path:r.path,state:r.states[t.state].id,...(t.not?{not:true}:{})};
      })});
  }
  if(!blocks.length && p.rule.kind==="recur") return {checkpoint};
  const protocol={...prior,blocks:[...prior?.blocks ?? [],...blocks],rules};
  const book=editDefinition(a,"",[{op:"protocol",value:protocol}]);
  return {checkpoint,book};
}

const code=(v:Uint8Array)=>String.fromCharCode(...v);
/** Match reachable source vectors and event identities, including
 * external events, after compressing and recompiling the guards. */
export function verifiesProjection(g:Exploration,p:ProgressGame,next:Exploration) {
  const proj=projection(g,p);
  if(!next.complete || next.nodes.length!==proj.reachable.size || next.edges.length!==proj.kept ||
      next.network.regions.length!==g.network.regions.length || next.deadlocks.length) return false;
  if(g.network.regions.some((r,i)=>r.path!==next.network.regions[i].path ||
      r.states.length!==next.network.regions[i].states.length ||
      r.states.some((s,j)=>s.id!==next.network.regions[i].states[j].id))) return false;
  const index=new Map(next.nodes.map((s,i)=>[code(s.state),i]));
  for(const i of proj.reachable) {
    const original=g.nodes[i];
    const after=index.get(code(original.state));
    if(after===undefined || (i===0 && after!==0) || next.nodes[after].terminal!==original.terminal) return false;
    const events=new Map(next.nodes[after].out.map(e=>[next.network.actions[e.action].id,e]));
    for(const e of original.out) {
      const a=g.network.actions[e.action];
      const translated=events.get(a.id);
      if(retains(p,e)) {
        if(!translated || next.network.actions[translated.action].external!==a.external ||
            !next.nodes[translated.to].state.every((v,k)=>v===g.nodes[e.to].state[k])) return false;
      } else if(translated || a.external) return false;
    }
  }
  return true;
}

type Solved = { game:ProgressGame; path:ProgressPath };
type Review = Solved & { projection:ReturnType<typeof projection>; checkpoint:string; blocks:Protocol["blocks"];
  next:Exploration; book?:Book; status:"ready"|"satisfied"|"conflict"; reason?:string };
export type Progress = Unknown | (Solved & { status:"impossible"|"limited"; reason:string }) | Review;

export function progress(a:Assembly,g:Exploration,id:string,preference:Preference="preserve",obligations?:Obligations):Progress {
  if(g.network!==a.network) fail("Check the current system before proposing changes.");
  const game=solveProgress(g,id,PROGRESS_WORK,preference,obligations);
  if("status" in game) return game;
  if(!validPartition(g,game.rule,game.rank,game.removed,obligations)) fail("The progress partition could not be verified.");
  return fromCertificate(a,g,game);
}

/** Linear policy extraction given an already checked partition. */
function fromCertificate(a:Assembly,g:Exploration,game:ProgressGame):Progress {
  const path=progressTrace(g,game);
  if(game.rank[0]===-1) return {status:"impossible",game,path,
    reason:game.obligations ? "No controller can keep these state-specific decisions and guarantee safe returns. Inspect the failure path." :
      "No controller can ensure safe returns from the initial state under these event assumptions."};
  const plan=compileControls(g,game.winning,e=>retains(game,e));
  if(!plan.feasible) return {status:"limited",game,path,reason:plan.reason!};
  try {
    const {checkpoint,book}=draft(a,g,game,plan.blocks);
    const next=book?explore(assemble(book)):g;
    if(!verifiesProjection(g,game,next) ||
        !next.findings.some(f=>f.rule.id===checkpoint && f.rule.kind==="recur" && f.verdict==="pass"))
      return {status:"limited",game,path,reason:"Could not recheck the exact controls and return rule. Reduce the model or split the requirements."};
    const data={game,path,projection:projection(g,game),checkpoint,blocks:plan.blocks,next};
    if(!next.ok) return {...data,status:"conflict",reason:"These controls cannot be applied while another rule is unresolved. Inspect the recheck."};
    return book ? {...data,status:"ready",book} : {...data,status:"satisfied"};
  } catch(error) {
    return {status:"limited",game,path,reason:error instanceof Error?error.message:"The proposed controls exceed model limits."};
  }
}

/** Check a supplied partition locally without running the game solver.
 * The preference is descriptive. Soundness depends on the two witnesses
 * themselves, even if they came from a different search algorithm. */
export function replayPartition(a:Assembly,g:Exploration,id:string,preference:Preference,
  rank:Int32Array,removed:Int32Array,obligations?:Obligations) {
  const rule=targets(g).find(r=>r.id===id) ?? fail("Unknown checkpoint.");
  if(g.network!==a.network || !validPartition(g,rule,rank,removed,obligations)) fail("Invalid recurrence certificate.");
  const n=g.nodes.length, target=new Uint8Array(n), hazard=new Uint8Array(n), mandatory=new Int32Array(n);
  let winning=0;
  for(let i=0;i<n;i++) {
    target[i]=Number(matches(g.nodes[i].state,rule.when));
    hazard[i]=Number(removed[i]===0);
    if(rank[i]>=0) winning++;
    for(const e of g.nodes[i].out) if(required(g,e,obligations)) mandatory[i]++;
  }
  return fromCertificate(a,g,{rule,rank,removed,target,hazard,mandatory,obligations,winning,preference,passes:0,work:0});
}
