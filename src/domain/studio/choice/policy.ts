import { fail } from "../format";
import { classify, limits, type Problem, type Prices, type Status } from "./grid";

export type Action={action:string;worst:number};
export type Tree=Action|{
  probe:string;cost:number;delay:number;worst:number;branches:Record<string,Tree>
};
export type Leg={probe:string;value:string;elapsed:number};
export type Step={wait:number;worst:number;action?:string;probe?:string};
type Profile={points:Step[];fixed:Action|null};
type Loss=(number|null)[][];
export type Option={state:Status;cost:number;best:number|null;worst:number|null};
export type Row={options:Option[];certain:number|null;possible:number|null};

function prepare(p:Problem):Row[]{
  return p.rows.map(row=>{
    const entries=p.alternatives.map(a=>({state:classify(row.values[a]),cost:row.values[a][0]!}));
    const cheapest=(allowOpen:boolean)=>{
      const costs=entries.filter(e=>e.state==="clear"||(allowOpen&&e.state==="open")).map(e=>e.cost);
      return costs.length?Math.min(...costs):null;
    };
    const certain=cheapest(false),possible=cheapest(true);
    // True feasible actions lie between certified and still possible.
    // Upper regret compares a certified choice to the cheapest possible
    // option. The lower bound lets us pick any possible choice and uses
    // only verified competitors. Never substitute a failing observation.
    const options=entries.map(e=>({...e,
      best:e.state==="excluded"?null:certain===null?0:Math.max(0,e.cost-certain),
      worst:e.state==="clear"?e.cost-possible!:null}));
    return {options,certain,possible};
  });
}

const byName=(a:string,b:string)=>a<b?-1:a>b?1:0;
function at(profile:Step[],wait:number){
  let lo=0,hi=profile.length;
  while(lo<hi){
    const i=(lo+hi)>>1;
    if(profile[i].wait<=wait)lo=i+1;
    else hi=i;
  }
  return profile[lo-1] as Step|undefined;
}
class Budget{
  states=0;
  operations=0;
  visit(n:number){
    this.operations+=n;
    if(this.operations>limits.operations)
      fail("This policy exceeds the comparison budget. Use fewer alternatives or observable conditions.");
  }
  state(){
    if(++this.states>limits.states)
      fail("More than 40,000 information states. Hide some readings or use fewer levels.");
  }
}

type Branch={code:number;value:string;rows:number[]};
type Start={probe:string;steps:Step[]};
function optimize(p:Problem,prices:Prices,loss:Loss,budget:Budget){
  const probes=Object.keys(prices.probes).sort(byName).map(name=>({
    name,...prices.probes[name],index:p.axes.findIndex(a=>a.name===name)
  }));
  const order=p.alternatives.map((name,i)=>({name,i})).sort((a,b)=>byName(a.name,b.name));
  const all=p.rows.map((_,i)=>i);
  // Each observable has one unread symbol followed by its levels. An
  // information state depends on the readings, never their order or a
  // hidden world ID. The additive deadline is charged once per reading.
  let states=1;
  const factors=probes.map(q=>{
    const f=states;
    states*=1+p.axes[q.index].levels.length;
    return f;
  });
  const cache=new Map<number,Profile>();
  const starts:Start[]=[];
  function split(group:number[],code:number,i:number):Branch[]{
    const a=probes[i].index;
    const parts=p.axes[a].levels.map((value,k)=>({code:code+(k+1)*factors[i],value,rows:[] as number[]}));
    for(const r of group)parts[p.rows[r].at[a]].rows.push(r);
    return parts.filter(s=>s.rows.length);
  }
  function solve(group:number[],code:number,mask:number):Profile{
    const prior=cache.get(code);
    if(prior)return prior;
    budget.state();
    budget.visit(group.length*order.length);
    let fixed:Action|null=null;
    for(const {name,i} of order){
      let worst=0,eligible=true;
      for(const r of group){
        const v=loss[r][i];
        if(v===null){eligible=false;break;}
        if(v>worst)worst=v;
      }
      if(eligible&&(!fixed||worst<fixed.worst))fixed={action:name,worst};
    }
    const candidates:Step[]=fixed?[{wait:0,...fixed}]:[];
    for(let i=0;i<probes.length;i++){
      if(!(mask&(1<<i)))continue;
      const {name,cost,delay}=probes[i],overhead=cost+delay;
      // Preserve all first-reading comparisons at the root even when
      // the best immediate choice already dominates a paid reading.
      if(code&&fixed&&fixed.worst<=overhead)continue;
      budget.visit(group.length);
      const children=split(group,code,i).map(s=>solve(s.rows,s.code,mask^(1<<i)).points);
      const steps:Step[]=[];
      if(!code)starts.push({probe:name,steps});
      if(children.length<2||children.some(c=>!c.length))continue;
      // For a worst-case wait, remaining time is the same on every branch.
      // The maximum of the child optima can only drop at a child breakpoint.
      const waits=[...new Set(children.flatMap(c=>c.map(s=>s.wait)))].sort((a,b)=>a-b);
      budget.visit(waits.length*children.length);
      for(const wait of waits){
        const best=children.map(c=>at(c,wait));
        if(best.some(x=>!x))continue;
        const worst=overhead+Math.max(...best.map(x=>x!.worst));
        if(steps.length&&steps.at(-1)!.worst<=worst)continue;
        const s={wait:delay+wait,worst,probe:name};
        steps.push(s);candidates.push(s);
      }
    }
    // Prefer less waiting for equal regret. At equal delay and loss
    // prefer a fixed action, then stable name order (generation order).
    candidates.sort((a,b)=>a.wait-b.wait||a.worst-b.worst);
    const points:Step[]=[];
    for(const option of candidates)if(!points.length||option.worst<points.at(-1)!.worst)points.push(option);
    const profile={points,fixed};
    cache.set(code,profile);
    return profile;
  }
  const root=solve(all,0,(1<<probes.length)-1);
  function expand(rows:number[],code:number,wait:number):Tree{
    const step=at(cache.get(code)!.points,wait);
    if(!step)return fail("No supporting action in the chosen policy.");
    if(step.action)return {action:step.action,worst:step.worst};
    const i=probes.findIndex(q=>q.name===step.probe);
    const {name:probe,cost,delay}=probes[i];
    const branches=Object.fromEntries(split(rows,code,i).map(s=>
      [s.value,expand(s.rows,s.code,step.wait-delay)]));
    return {probe,cost,delay,worst:step.worst,branches};
  }
  const selected=at(root.points,prices.max_wait);
  const tree=selected?expand(all,0,selected.wait):null;
  return {fixed:root.fixed,points:root.points,selected:selected??null,tree,
    minimumWait:root.points.find(s=>s.worst<=p.regret)?.wait??null,
    first:starts.map(s=>({probe:s.probe,selected:at(s.steps,prices.max_wait)??null,
      possible:s.steps[0]?.wait??null}))};
}

export function replay(tree:Tree,p:Problem,world:number){
  const history:Leg[]=[];
  let fee=0,wait=0;
  while("probe" in tree){
    const probe=tree.probe;
    const i=p.axes.findIndex(a=>a.name===probe);
    const value=p.axes[i].levels[p.rows[world].at[i]];
    history.push({probe:tree.probe,value,elapsed:tree.delay});
    fee+=tree.cost;wait+=tree.delay;
    tree=tree.branches[value];
  }
  return {action:tree.action,history,fee,wait};
}

export function analyze(problem:Problem,prices:Prices){
  const rows=prepare(problem),budget=new Budget();
  const open=rows.reduce((n,r)=>n+r.options.filter(x=>x.state==="open").length,0);
  const upper=optimize(problem,prices,rows.map(r=>r.options.map(x=>x.worst)),budget);
  const lower=open?optimize(problem,prices,rows.map(r=>r.options.map(x=>x.best)),budget):upper;
  const worst=upper.tree?.worst??null,floor=lower.tree?.worst??null;
  if(worst!==null&&(floor===null||floor>worst))return fail("Inconsistent regret bounds.");
  const status:"ready"|"open"|"hold"=worst!==null&&worst<=problem.regret?"ready":floor===null||floor>problem.regret?"hold":"open";
  const ledger=upper.tree?problem.rows.map((_,i)=>{
    const run=replay(upper.tree!,problem,i);
    const a=problem.alternatives.indexOf(run.action);
    const option=rows[i].options[a];
    if(option.worst===null||run.wait>prices.max_wait)return fail("The replay is outside the promised limits.");
    return {...run,loss:option.worst+run.fee+run.wait,regret:option.worst};
  }):[];
  if(worst!==null&&Math.max(...ledger.map(r=>r.loss))!==worst)fail("Replay does not support the bound.");
  const blocked=rows.findIndex(r=>r.possible===null);
  const firstOpen=rows.findIndex(r=>r.options.some(x=>x.state==="open"));
  return {status,open,rows,upper,lower,worst,floor,ledger,
    blocked:blocked<0?null:blocked,firstOpen:firstOpen<0?null:firstOpen,
    witness:worst===null?null:ledger.findIndex(r=>r.loss===worst),work:{...budget}};
}
export type Decision=ReturnType<typeof analyze>;

export type Advice=
  |{status:"hold";reason:"policy"|"unexpected"|"late"|"unknown"}
  |{status:"review";action:string;spent:number;elapsed:number}
  |{status:"read";probe:string;values:string[];cost:number;delay:number;spent:number;elapsed:number};

export function observe(policy:Decision,history:Leg[]):Advice{
  if(policy.status!=="ready"||!policy.upper.tree)return {status:"hold",reason:"policy"};
  let node=policy.upper.tree,spent=0,elapsed=0;
  for(const r of history){
    if(!("probe" in node)||r.probe!==node.probe)return {status:"hold",reason:"unexpected"};
    if(!Number.isSafeInteger(r.elapsed)||r.elapsed<0||r.elapsed>node.delay)return {status:"hold",reason:"late"};
    if(!Object.hasOwn(node.branches,r.value))return {status:"hold",reason:"unknown"};
    spent+=node.cost;elapsed+=r.elapsed;
    node=node.branches[r.value];
  }
  return "action" in node?{status:"review",action:node.action,spent,elapsed}:
    {status:"read",probe:node.probe,values:Object.keys(node.branches),cost:node.cost,delay:node.delay,spent,elapsed};
}
