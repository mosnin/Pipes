import {BOUNDS, fail} from "../format";
import {type Scenario, type Outcome, checkWitnesses, minimizeCauses} from "./minimize";

export type Duty = { starts:number[]; ends:number[]; tolerance:number };
export type Control = { name:string; cost:number; events:number[]; wires:number[]; state:"available"|"required"|"excluded" };
export type Problem = Pick<Scenario,"size"|"edges"|"events"> & {duties:Duty[]; controls:Control[]};
export type Limits = { probes:number; branches:number };
export type Evidence = {
  duty:number; tolerance:number; verdict:"pass"|"fail"|"unknown";
  lower:number|null; upper:number|null; proof:Outcome["proof"]|"pending";
  survivor:number[]; events:number[];
};
export type Obstacle = {
  duty:number; events:number[]; crossing:number[]; loss:number; options:number[];
};
export type Plan = {
  status:"optimal"|"bounded"|"impossible"|"unknown";
  proof:"baseline"|"packing"|"search"|"unavoidable"|"range";
  selected:number[]; lower:number|null; upper:number|null;
  before:Evidence[]; after:Evidence[]; obstacles:Obstacle[];
  charges:number[]; packed:number; probes:number; budget:number; branches:number; surveys:number;
  limit:"probes"|"branches"|"work"|"evidence"|"inner"|null;
};
type Node = {state:Int8Array; paid:number; floor:number};

export const maxControls=96, maxDuties=12, maxObstacles=128;
const maxReferences=4*BOUNDS.links;
const indices=(n:number,pred:(id:number)=>boolean)=>{
  const out:number[]=[];
  for(let i=0;i<n;++i)if(pred(i))out.push(i);
  return out;
};
function validIds(ids:number[],count:number){
  return ids.length<=count && ids.every(i=>Number.isInteger(i)&&i>=0&&i<count) && new Set(ids).size===ids.length;
}
const sum=(ids:number[],items:{cost:number}[])=>ids.reduce((x,i)=>x+items[i].cost,0);
const integer=(x:number,min:number,max:number)=>Number.isSafeInteger(x)&&x>=min&&x<=max;

function validate(p:Problem,limits:Limits) {
  const {size,events,edges,duties,controls}=p;
  if(!integer(size,2,BOUNDS.parts+1)||edges.length>BOUNDS.links||events.length>BOUNDS.links||
    duties.length<1||duties.length>maxDuties||controls.length>maxControls||
    !integer(limits.probes,2,8192)||!integer(limits.branches,0,4096))
    fail("Check the size, route count and search limits.");
  const ranks=new Set(edges.map(e=>e.rank));
  if(ranks.size!==edges.length||edges.some(e=>!integer(e.from,0,size-1)||!integer(e.to,0,size-1)||!integer(e.rank,0,BOUNDS.links-1)))
    fail("Use distinct active wires inside this boundary.");
  for(const {starts,ends,tolerance} of duties) {
    const start=new Set(starts);
    if(!starts.length||!ends.length||!validIds(starts,size)||!validIds(ends,size)||ends.some(i=>start.has(i))||!integer(tolerance,0,1000000000))
      fail("Choose separate endpoints and a whole loss tolerance.");
  }
  const valid=(w:number[])=>validIds(w,BOUNDS.links)&&w.every(k=>ranks.has(k));
  let refs=0, assignments=0;
  for(const e of events) {
    if((refs+=e.wires.length)>maxReferences||!integer(e.cost,1,1000000)||!valid(e.wires))
      fail("Check the cause costs and active wire assignments.");
  }
  for(const option of controls){
    const n=option.wires.length+option.events.length;
    if(!n||(assignments+=n)>maxReferences||!integer(option.cost,1,1000000)||
       !["available","required","excluded"].includes(option.state)||!valid(option.wires)||!validIds(option.events,events.length))
      fail("Each control needs a cost and distinct events or active wires. Use at most 19,200 assignments.");
  }
  // Bound the combined work of all inner searches. A plan does not get
  // a fresh full probe budget every time it asks about another route.
  return Math.min(limits.probes, Math.floor(BOUNDS.studyWork/(size+events.length+edges.length+refs+assignments+controls.length)));
}

// Preventing an event and shielding an individual wire are distinct
// assumptions. Neither can restore a wire omitted before this study.
export function protectedEvents(p:Problem, selected:number[]){
  const prevent=new Set<number>(), shield=new Set<number>();
  for(const id of selected){
    for(const i of p.controls[id].events)prevent.add(i);
    for(const k of p.controls[id].wires)shield.add(k);
  }
  return p.events.map((e,i)=>({...e,wires:prevent.has(i)?[]:e.wires.filter(k=>!shield.has(k))}));
}

function boundary(p:Problem,duty:number,removed:number[]) {
  const {starts,ends}=p.duties[duty];
  const lost=new Set(removed);
  const adj=Array.from({length:p.size},()=>[] as number[]);
  for(const e of p.edges)if(!lost.has(e.rank))adj[e.from].push(e.to);
  const queue=[...starts],seen=new Set(queue);
  for(const from of queue)for(const to of adj[from])if(!seen.has(to)){seen.add(to);queue.push(to);}
  if(ends.some(i=>seen.has(i)))fail("A reported loss still has an active route.");
  return p.edges.filter(e=>seen.has(e.from)&&!seen.has(e.to)).map(e=>e.rank).sort((a,b)=>a-b);
}

function alternatives(p:Problem,events:number[],crossing:number[]){
  const causes=new Set(events),links=new Set(crossing);
  return indices(p.controls.length,i=>{
    const action=p.controls[i];
    return action.state!=="excluded" && (action.events.some(k=>causes.has(k))||action.wires.some(k=>links.has(k)));
  });
}

// Even after changing other protections, these affordable events still
// disconnect this boundary unless at least one control touches a named
// event or a crossing wire. A hit is necessary, never assumed sufficient.
function obstacle(p:Problem,duty:number,events:Scenario["events"],out:Outcome){
  const crossing=boundary(p,duty,out.removed);
  const links=new Set(crossing);
  const causes=out.selected.filter(i=>events[i].wires.some(k=>links.has(k)));
  return {duty,crossing,events:causes,loss:sum(causes,p.events),options:alternatives(p,causes,crossing)};
}

// Verify the crossing and its list of possible repairs against the original
// problem, without trusting the particular search that discovered it.
export function validObstacle(p:Problem,row:Obstacle){
  const {duty,events,loss,options,crossing}=row;
  if(!p.duties[duty]||!validIds(events,p.events.length)||!validIds(crossing,BOUNDS.links)||
     sum(events,p.events)!==loss||loss>p.duties[duty].tolerance)return false;
  const affected=new Set(events.flatMap(i=>p.events[i].wires));
  const ranks=new Set(p.edges.map(e=>e.rank));
  if(crossing.some(k=>!ranks.has(k)||!affected.has(k)))return false;
  const wanted=alternatives(p,events,crossing);
  if(wanted.length!==options.length||wanted.some((id,i)=>id!==options[i]))return false;
  const blocked=new Set(crossing), seen=new Set(p.duties[duty].starts);
  const adj=Array.from({length:p.size},()=>[] as number[]);
  for(const e of p.edges)if(!blocked.has(e.rank))adj[e.from].push(e.to);
  for(const source of seen)for(const next of adj[source])seen.add(next);
  return !p.duties[duty].ends.some(i=>seen.has(i));
}

// Raise one price per unhandled loss until an available control is tight.
// These charges sum to a lower bound on *additional* spend. At a leaf,
// an empty option list proves that no extension can satisfy the duties.
function pack(node:Node, obstacles:Obstacle[], controls:Control[]){
  const left=controls.map(d=>d.cost);
  const charges=obstacles.map(()=>0);
  const active=obstacles.map((o,i)=>({i,ids:o.options.filter(id=>node.state[id]===0)}))
    .filter(({i})=>!obstacles[i].options.some(id=>node.state[id]===1))
    .sort((a,b)=>a.ids.length-b.ids.length||a.i-b.i);
  let limit=node.paid, pivot=-1;
  if(active.length){
    const hits=new Uint16Array(controls.length);
    for(const {i,ids} of active){
      if(!ids.length)return {limit:Infinity,pivot:-1,charges};
      const delta=Math.min(...ids.map(id=>left[id]));
      charges[i]=delta;
      limit+=delta;
      for(const id of ids){hits[id]++;left[id]-=delta;}
    }
    // Branch on one affordable option from the most constrained loss.
    for(const id of active[0].ids){
      if(pivot===-1||hits[id]*controls[pivot].cost>hits[pivot]*controls[id].cost)pivot=id;
    }
  }
  return {limit,pivot,charges};
}

type Survey = {rows:Evidence[]; verdict:Evidence["verdict"]; loss?:Obstacle};
export function planProtection(p:Problem, limits:Limits):Plan{
  const budget=validate(p,limits);
  const {controls,duties}=p;
  const n=controls.length;
  const root:Int8Array=Int8Array.from(controls,x=>x.state==="required"?1:x.state==="excluded"?-1:0);
  const chosen=(state:Int8Array)=>indices(n,i=>state[i]===1);
  const paid=sum(chosen(root),controls);
  const head:Node={state:root,paid,floor:paid};
  const obstacles:Obstacle[]=[];
  let probes=0,branches=0,surveys=0,work=0,volume=0,span=0;
  let limit:Plan["limit"]=null;
  let best:number[]=[],upper=Infinity,pending=Infinity;
  let after:Evidence[]=[];
  function survey(state:Int8Array,full=false):Survey {
    const ids=chosen(state), events=protectedEvents(p,ids);
    surveys++;
    const rows:Evidence[]=[];
    let loss:Obstacle|undefined;
    for(let duty=0;duty<duties.length;duty++){
      const {starts,ends,tolerance}=duties[duty];
      const room=budget-probes;
      if(room<2||(!full&&loss)){
        rows.push({duty,tolerance,lower:null,upper:null,proof:"pending",verdict:"unknown",survivor:[],events:[]});
        continue;
      }
      const model={size:p.size,edges:p.edges,starts,ends,events};
      const out=minimizeCauses(model,Math.min(4096,room));
      probes+=out.probes;
      if(!checkWitnesses(model,out))fail("A protected route failed its witness check.");
      const {lower,upper,proof,survivor,selected}=out;
      const verdict=out.status==="immune"||lower!==null&&lower>tolerance?"pass":
        upper!==null&&upper<=tolerance?"fail":"unknown";
      if(verdict==="fail"&&!loss){
        loss=obstacle(p,duty,events,out);
        if(!validObstacle(p,loss)||loss.options.some(id=>state[id]===1))
          fail("The proposed change does not match the verified crossing.");
      }
      rows.push({duty,tolerance,lower,upper,proof,verdict,survivor,events:selected});
    }
    return {rows,verdict:loss?"fail":rows.every(e=>e.verdict==="pass")?"pass":"unknown",loss};
  }
  function saveLoss(loss:Obstacle){
    const weight=loss.options.length+loss.events.length+loss.crossing.length;
    if(obstacles.length>=maxObstacles||volume+weight>maxReferences*2)return false;
    obstacles.push(loss);volume+=weight;span+=loss.options.length+1;
    return true;
  }
  const start=survey(root,true);
  function finish(noPlan=false):Plan{
    const charged=pack(head,obstacles,controls);
    const packed=Number.isFinite(charged.limit)?charged.limit:paid;
    const feasible=Number.isFinite(upper);
    // Each unfinished subtree retains its own floor. The minimum is a
    // whole-plan bound. A low-cost invalid proposal is never an incumbent.
    const lower=Math.max(packed,Math.min(pending,upper));
    const exact=feasible&&lower===upper;
    if(feasible&&lower>upper)fail("The protection bounds are inconsistent.");
    return {
      status:noPlan?"impossible":exact?"optimal":feasible?"bounded":"unknown",
      proof:noPlan?"unavoidable":!exact?"range":start.verdict==="pass"?"baseline":packed===upper?"packing":"search",
      lower:noPlan||!Number.isFinite(lower)?null:lower,upper:feasible?upper:null,selected:best,
      before:start.rows,after,obstacles,charges:charged.charges,packed,probes,budget,branches,surveys,
      limit:noPlan||exact?null:limit
    };
  }
  if(start.verdict==="pass"){
    best=chosen(root);upper=paid;after=start.rows;return finish();
  }
  if(start.loss){
    saveLoss(start.loss);
    if(start.loss.options.length===0)return finish(true);
  }
  const all=Int8Array.from(root,v=>v===0?1:v);
  const full=all.every((v,i)=>v===root[i])?start:survey(all,true);
  if(full.loss){
    if(full.loss.options.length!==0)fail("Unexpected open control after applying every available change.");
    saveLoss(full.loss);return finish(true);
  }
  if(full.verdict==="pass"){best=chosen(all);upper=sum(best,controls);after=full.rows;}
  if(start.verdict==="unknown"){
    pending=paid;limit=budget-probes<2?"probes":"inner";return finish();
  }

  // Explore include/exclude partitions of the controls. Reuse every new
  // counterexample in both subtrees. If all known cuts are hit, ask the
  // graph again. An entirely different route can be the next loss.
  const open:Node[]=[head];
  while(open.length){
    const node=open.pop()!;
    if(node.floor>=upper)continue;
    if((work+=n+2*span)>BOUNDS.studyWork){
      limit="work";open.push(node);break;
    }
    const {limit:floor,pivot}=pack(node,obstacles,controls);
    node.floor=Math.max(node.floor,floor);
    if(node.floor>=upper)continue;
    if(pivot!==-1){
      if(branches>=limits.branches){limit="branches";open.push(node);break;}
      branches++;
      const yes=node.state.slice(), no=node.state.slice();
      yes[pivot]=1;no[pivot]=-1;
      open.push({...node,state:no});
      const cost=node.paid+controls[pivot].cost;
      if(cost<upper) open.push({state:yes,paid:cost,floor:Math.max(cost,node.floor)});
      continue;
    }
    if(budget-probes<2){limit="probes";open.push(node);break;}
    const answer=survey(node.state);
    if(answer.loss){
      if(!saveLoss(answer.loss)){limit="evidence";open.push(node);break;}
      if(!answer.loss.options.length)return finish(true);
      open.push(node);
    }else if(answer.verdict==="pass"){
      best=chosen(node.state);upper=node.paid;after=answer.rows;
    }else{
      pending=Math.min(pending,node.floor);
      limit=budget-probes<2?"probes":"inner";
    }
  }
  for(const node of open)pending=Math.min(pending,node.floor);
  return finish();
}