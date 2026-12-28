// Enumerate explicit partitions by recursive Cartesian products, with no
// rank arithmetic. A separate integer controller integrates the load seen
// by each physical tank. Compare every installed reading at every step.
import {createJiti} from "jiti";
import assert from "node:assert/strict";
import {resolve} from "node:path";
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {assemble}=load("@/domain/studio/assemble");
const {evaluate}=load("@/domain/studio/evaluate");
const {example}=load("@/domain/studio/examples");
const {book,component,stock,constant,flow,outside,mount,carry}=load("@/domain/studio/examples/helpers");
const {audit}=load("@/domain/studio/boundary/audit");
const {choose}=load("@/domain/studio/boundary/catalog");
const {compareStorage}=load("@/domain/studio/sharing/compare");
const {derive,storageTree}=load("@/domain/studio/sharing/partition");

const steps=18,perLeaf=10,seed=87654321;
let state=seed;
const integer=n=>(state=(Math.imul(state,1664525)+1013904223)>>>0)%n;
const stats={seed,trees:0,choices:0,levels:0,controllers:0,balances:0,sizes:[]};
const ports=[
  {id:"receive",kind:"inflow",binds:"mass",name:"Receive"},
  {id:"withdraw",kind:"outflow",binds:"mass",name:"Withdraw"}
];
function setup(shape,passive=false){
  const size=shape.reduce((n,x)=>n*x,1);
  const defs=[];
  for(let depth=shape.length;depth>=0;depth--){
    const n=shape[depth]??0,sites=shape.slice(depth).reduce((n,k)=>n*k,1);
    const parts=[stock("mass","Inventory",perLeaf*sites,"kg",true)];
    const links=[],members=[];
    for(let j=0;j<n;j++){
      const name="c"+String(j).padStart(2,"0");
      parts.push(mount(name,name,"tier"+(depth+1)));
      members.push(name+".receive");
    }
    if(!n&&!passive){
      parts.push(constant("early","Early",1,"kg/s"),constant("late","Late",1,"kg/s"),
        constant("fill","Restock",1,"kg/s"),constant("shift","Changeover",6,"s"),
        constant("quantum","Quota",size,"kg"),constant("scale","Scale",1,"kg/s"),
        flow("use","Delivered","min(if(time < shift, early, late), floor(mass / quantum) * scale)","kg/s",true),
        flow("incoming","Replenishment","fill","kg/s",true),outside("sink","Demand"),outside("inlet","Supply"));
      links.push(...carry("mass","use","sink"),...carry("inlet","incoming","mass"));
    }
    const d=component("tier"+depth,"Tier "+depth,"Integer model",parts,links,ports);
    if(members.length)d.sharedStocks=[{stock:"mass",members}];
    defs.unshift(d);
  }
  const children=defs[0].parts.slice(1);
  const leaves=[],initial=new Map(),parent=new Map(),descendants=new Map();
  function visit(at,depth,boss,scope,ref){
    const key=at+"mass",n=shape[depth]??0;
    initial.set(key,perLeaf*shape.slice(depth).reduce((k,s)=>k*s,1));
    if(boss)parent.set(key,boss);
    const below=[];
    if(!n){
      const spec={early:integer(16)+1,late:integer(10)+1,shift:integer(14)+1,fill:integer(6)};
      leaves.push({key,at,...spec});
      if(!passive){
        ref.settings??={};
        for(const [id,v] of Object.entries(spec))ref.settings[scope+id]=v;
      }
    }else for(let i=0;i<n;i++){
      const prefix="c"+String(i).padStart(2,"0")+".";
      below.push(visit(at+prefix,depth+1,key,depth?scope+prefix:"",depth?ref:children[i]));
    }
    descendants.set(key,below);
    return key;
  }
  visit("",0);
  function enumerate(k){
    const kids=descendants.get(k);
    let splits=[[]];
    if(!kids.length)return [[k]];
    for(const child of kids){
      const local=enumerate(child);
      const prefix=splits;
      splits=local.flatMap(suffix=>prefix.map(list=>list.concat(suffix)));
    }
    return [[k],...splits];
  }
  const model=book(steps,1,"s",...defs);model.method="euler";
  return {a:assemble(model),leaves,initial,parent,enumerate};
}
function check(toy,active,i){
  const {a,leaves,initial,parent}=toy;
  const {plan,candidate}=derive(a,"mass",i);
  assert.deepEqual(plan.active,active);
  assert.equal(active.reduce((n,k)=>n+initial.get(k),0),perLeaf*leaves.length);
  const stock=new Map(active.map(k=>[k,initial.get(k)]));
  const at=new Map();
  for(const site of initial.keys()){
    let current=site;
    const above=[];
    while(current){
      if(stock.has(current))above.push(current);
      current=parent.get(current);
    }
    assert.ok(above.length<=1);
    if(above.length)at.set(site,above[0]);
    else assert.ok(plan.idle.includes(site));
  }
  const {run,negatives}=evaluate(candidate,{},false,"trace");
  assert.equal(negatives.length,0);
  for(let t=0;t<=steps;t++){
    for(const site of initial.keys()){
      const expected=stock.get(at.get(site))??0;
      assert.equal(run.series[site][t],expected,site+" at "+t+" in design "+i);
      stats.levels++;
    }
    if(t===steps)break;
    const next=new Map(stock);
    for(const leaf of leaves){
      assert.ok(at.has(leaf.key));
      const owner=at.get(leaf.key),q=stock.get(owner);
      const use=Math.min(t<leaf.shift?leaf.early:leaf.late,Math.floor(q/leaves.length));
      assert.equal(run.series[leaf.at+"use"][t],use);
      next.set(owner,next.get(owner)+leaf.fill-use);
      stats.controllers++;
    }
    for(const [key,x] of next)stock.set(key,x);
  }
  const bill=audit(run,choose(candidate,"","mass"),"").totals;
  assert.equal(bill.consistent,true);
  assert.equal(bill.opening,perLeaf*leaves.length);
  assert.equal(bill.closing,[...stock.values()].reduce((s,x)=>s+x,0));
  stats.balances++;
}
for(const shape of [[1,1,1,1,1],[2,2],[2,2,2],[3,2],[2,3,2],[3,3],[4,3],[3,2,2],[4,2,2]]){
  const toy=setup(shape);
  const choices=toy.enumerate("mass");
  assert.equal(Number(storageTree(toy.a,"mass").count),choices.length);
  assert.equal(new Set(choices.map(c=>c.join("/"))).size,choices.length);
  for(const [i,active] of choices.entries())check(toy,active,i);
  stats.trees++;stats.choices+=choices.length;stats.sizes.push({shape,choices:choices.length});
}
// 64 independent two-way choices plus one shared owner. Check both ends
// and the vicinity of the floating point integer limit directly.
const {a}=setup([64,1],true);
const large=storageTree(a,"mass"),last=2n**64n;
assert.equal(large.count,last+1n);
const sampled=[0n,1n,2n**53n,2n**53n+1n,last-1n,last];
for(const i of sampled){
  const {candidate,plan}=derive(a,"mass",String(i));
  const run=evaluate(candidate).run;
  if(i===0n)assert.deepEqual(plan.active,["mass"]);
  else for(let j=0;j<64;j++){
    const down=Boolean((i-1n)&(1n<<BigInt(j)));
    const key="c"+String(j).padStart(2,"0")+".";
    assert.equal(plan.active[j],key+(down?"c00.":"")+"mass");
    assert.equal(run.series[key+"mass"][0],down?0:perLeaf);
    assert.equal(run.series[key+"c00.mass"][0],perLeaf);
  }
}
stats.large={count:String(large.count),checked:sampled.map(String)};
const grid=assemble(example("grid"));
stats.grid=[];
for(const finer of [false,true]){
  const data=await compareStorage(grid,{stock:"energy",locations:true,finer});
  assert.ok(data.entries.every(e=>e.status==="measured"&&e.result.opening===160));
  stats.grid.push({id:data.id,source:data.source,dt:data.dt,unit:data.unit,metric:data.metric,
    entries:data.entries.map(x=>({index:x.index,id:x.id,locations:x.result.locations,shortfall:x.result.value,
      passed:x.result.passed,tested:x.result.tested}))});
}
console.log(JSON.stringify(stats,null,2));
