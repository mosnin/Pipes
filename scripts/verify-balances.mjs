// Independent integer shift-register oracle and full-library refinement sweep.
// Pass --lean <path> to save exact solver records for kernels/balance/Balance.lean.
import { createJiti } from "jiti";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { writeFileSync } from "node:fs";
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {simulate}=load("@/domain/dynamics/simulate");
const {assemble}=load("@/domain/studio/assemble");
const {evaluate}=load("@/domain/studio/evaluate");
const {audit}=load("@/domain/studio/boundary/audit");
const {accounts,covers,choose}=load("@/domain/studio/boundary/catalog");
const {book,component,stock,flow,constant,mount,outside,carry}=load("@/domain/studio/examples/helpers");
const {EXAMPLES}=load("@/domain/studio/examples");
const list=n=>Array.from({length:n},(_,i)=>i);
const sum=a=>a.reduce((s,t)=>s+t,0);
const start=642077;
let seed=start;
const pick=n=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)>>>6)%n;
const output=[];
const stats={seed:start,networks:0,intervals:0,transfers:0,opposing:0,steps:0,stores:0,solverWindows:0,
  library:EXAMPLES.length,refined:0,peak:0};
const ids=[1,2,3,4];
const T=12;
const cells=component("cell","Cell","One stock and two external ports.",[stock("level","Stock",30,"part")],[],
  [{id:"take",kind:"outflow",name:"Send",binds:"level"},{id:"give",kind:"inflow",name:"Take",binds:"level"}]);
const path=i=>"loc"+i;
const key=i=>path(i)+".level";
const amount=(m,k)=>m.base+(k>=m.on&&k<m.off?m.pulse:0);

// All four sites reuse the same definition. Step size one, Euler, and an
// integer residence time equal to the number of stages makes each hidden
// chain an exact shift register. Explicit pipelines obey the same oracle.
for(let caseId=0;caseId<48;caseId++){
  const parts=[...ids.map(i=>mount(path(i),"Site "+i,"cell")),outside()];
  const edges=[];
  const tracks=ids.map(key);
  const order=[0,1,3,"pipeline"];
  const model=[[0,1],[1,2],[2,3],[3,4],[4,1],[4,0],[1,3],[2,4]].map(([src,dst],i)=>{
    const mode=order[(i+caseId)%4];
    const n=mode==="pipeline"?pick(3)+1:mode;
    const id="pipe"+i,base=pick(11)-5,pulse=pick(17)-8,on=pick(6)+1,span=pick(4)+1;
    parts.push(constant("b"+i,"Background",base,"part/day"),constant("u"+i,"Change",pulse,"part/day"),
      flow(id,"Transfer "+i,"b"+i+" + u"+i+" * pulse("+on+", "+span+")","part/day"));
    edges.push(...carry(src?path(src)+".take":"outside",id,dst?path(dst)+".give":"outside",
      n?{time:n,order:mode}:undefined));
    const store=n?tracks.push(id):0;
    return {id,src,dst,base,pulse,on,off:on+span,store,n};
  });
  const graph={...book(T,1,"day",component("factory","Factory","Reversible network",parts,edges),cells),method:"euler"};
  const a=assemble(graph),q=choose(a,"");
  const forcing=list(T).map(()=>ids.map(()=>pick(5)-2));
  const jump={when:pick(10)+1,i:pick(4)+1,delta:pick(11)-5};
  const run=simulate(a.root.graph,{traceTransfers:true,impulse:{step:jump.when,changes:{[key(jump.i)]:jump.delta}},
    sample:(_t,i)=>({rates:Object.fromEntries(ids.map(s=>[key(s),forcing[i]?.[s-1]??0]))})});
  assert.ok(run.ok,run.problems.map(p=>p.message).join(" "));
  const byId=tracks.map((p,i)=>i<4?run.series[p]:run.material.stored[q.channels.find(c=>c.path===p).received]);
  const oracle=[ids.map(()=>30).concat(model.filter(m=>m.store).map(m=>m.base*m.n))];
  const legs=[];
  for(let k=0;k<T;k++){
    const row=[];
    for(const m of model){
      const sent=amount(m,k),landed=amount(m,k-m.n);
      if(!m.store)row.push([m.src,m.dst,sent]);
      else row.push([m.src,m.store,sent],[m.store,m.dst,landed]);
    }
    for(const i of ids)row.push([0,i,forcing[k][i-1]+(jump.when===k+1&&i===jump.i?jump.delta:0)]);
    legs.push(row);
    const after=oracle[k].slice();
    for(const [src,dst,num] of row){
      if(src)after[src-1]-=num;
      if(dst)after[dst-1]+=num;
    }
    oracle.push(after);
    for(const i of list(tracks.length))assert.equal(byId[i][k+1],after[i],JSON.stringify({caseId,k,track:tracks[i]}));
  }
  const intervals=[[0,T],[2+pick(5),8+pick(4)],...list(T).map(i=>[i,i+1])];
  for(const [first,last] of intervals){
    const slice=legs.slice(first,last);
    const condensed=legs[first].map(([x,y],j)=>[x,y,sum(slice.map(row=>row[j][2]))]);
    const observed=byId.map(row=>row[last]-row[first]);
    for(const mask of list(16)){
      const selected=mask?ids.filter(i=>mask&(1<<(i-1))):list(tracks.length).map(i=>i+1);
      const roots=mask?selected.map(path):[""];
      const b=audit(run,q,roots[0],first,last,roots.slice(1)),t=b.totals;
      const expected=sum(selected.map(i=>observed[i-1]));
      assert.equal(t.consistent,true);assert.equal(t.peak,0);
      assert.equal(t.delta,expected);assert.equal(t.expected,expected);
      assert.equal(t.opening,sum(selected.map(i=>oracle[first][i-1])));
      assert.equal(t.closing,sum(selected.map(i=>oracle[last][i-1])));
      assert.equal(b.entries.length,selected.length);
      let incoming=0,outgoing=0,direct=0;
      for(const row of slice){
        for(const [x,y,m] of row.slice(0,-4)){
          if(selected.includes(x)===selected.includes(y))continue;
          const change=selected.includes(y)?m:-m;
          incoming+=Math.max(0,change);outgoing+=Math.max(0,-change);
        }
        for(const [,y,m] of row.slice(-4))if(selected.includes(y))direct+=m;
      }
      assert.deepEqual([t.in,t.out,t.adjustment],[incoming,outgoing,direct]);
      if(b.sections.some(s=>s.moved.forward>0&&s.moved.reverse>0))stats.opposing++;
      output.push([selected.join(","),condensed.map(row=>row.join(",")).join(" "),observed.join(","),expected].join("|"));
      stats.intervals++;stats.transfers+=condensed.length;
      stats.steps+=last-first;stats.stores+=selected.length;
    }
  }
  stats.networks++;
}
for(const demo of EXAMPLES){
  const a=assemble(demo.build());
  for(const refine of [false,true]){
    const result=evaluate(a,{},refine,"trace");
    const n=result.run.times.length-1;
    if(refine)stats.refined++;
    for(const group of accounts(a))for(const path of a.scopes.keys())if(covers(group,path)){
      for(const [f,l] of [[0,n],[Math.floor(.2*n),Math.ceil(.65*n)],[n-1,n]]){
        const bill=audit(result.run,group,path,f,l);
        assert.ok(bill.totals.consistent,[demo.id,path,group.unit,f,l,bill.totals.peak].join(" "));
        stats.peak=Math.max(stats.peak,bill.totals.peak);stats.solverWindows++;
      }
    }
  }
}
if(process.argv[2]==="--lean")writeFileSync(process.argv[3],output.join("\n")+"\n");
console.log(JSON.stringify(stats,null,2));
