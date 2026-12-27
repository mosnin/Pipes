// Independent scalar definitions, including the ordering of -0 and +0.
import { strict as assert } from "node:assert";
import { createJiti } from "jiti";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";

const get=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {extrema,until}=get("@/domain/studio/temporal/window");
const {monitor}=get("@/domain/studio/temporal/monitor");
const {explain}=get("@/domain/studio/temporal/witness");
const {assemble}=get("@/domain/studio/assemble");
const {example}=get("@/domain/studio/examples");
const {study}=get("@/domain/studio/study");
const {replayTimedCase}=get("@/domain/studio/temporal/case");

let tests=0;
const vals=[-1,-0,0,1];
for(let n=1;n<=3;n++)for(let code=0;code<4**(n*2);code++){
 const row=p=>Float64Array.from({length:n},(_,i)=>vals[Math.floor(code/4**(i+p))%4])
 const l=row(0),r=row(n)
 for(let from=0;from<=n+1;from++)for(let to=from;to<=n+1;to++)for(const s of [Infinity,-Infinity]){
   const always=extrema(l,from,to,false,s), eventually=extrema(l,from,to,true,s), done=until(l,r,from,to,s)
   for(let t=0;t<n;t++){
    let weak=Infinity, finish=-Infinity
    for(let i=t;i<=t+to;i++){
      if(i>=t+from)finish=Math.max(finish, Math.min(weak,r[i]??s))
      weak=Math.min(weak,l[i]??s)
    }
    const vs=Array.from({length:to-from+1},(_,i)=>l[t+from+i]??s)
    assert.equal(always[t], Math.min(...vs)); assert.equal(eventually[t],Math.max(...vs))
    assert.equal(done[t],finish);tests+=3
   }
 }
}

const names=["gte","lte","rise","not","always","eventually","and","or","implies","until"];
const results={};
let seed=90702;
function random(n) {
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  return Math.floor(seed*n/4294967296);
}
const array=(n,f)=>Array.from({length:n},(_,i)=>f(i));
const encode=(x)=>x===Infinity ? 101 : x===-Infinity ? -101 : Object.is(x,-0) ? -1 : Object.is(x,0) ? 1 : x*2+Math.sign(x);
const trials=[];
let witnesses=0;
for(let count=0;count<300;count++) {
  const n=random(18)+2;
  const series={x:array(n,()=>random(9)-4), y:array(n,()=>random(9)-4)};
  const rows=array(16,i=>{
    const op=names[i<2 ? i : random(names.length)];
    const id="f"+i;
    if (i<2 || op==="gte" || op==="lte") return {op,id,path:random(2)?"x":"y",limit:random(5)-2,unit:"",scale:1};
    const dep=()=>"f"+random(i);
    if (op==="not" || op==="rise") return {op,id,input:dep()};
    const from=random(4),to=from+random(6);
    if (op==="always" || op==="eventually") return {op,id,input:dep(),from,to};
    return {op,id,left:dep(),right:dep(),...(op==="until"?{from,to}:{})};
  });
  const program={scope:"",path:"test",inputs:["x","y"],contract:{rows,id:"test",timeUnit:"s",name:"Test"}};
  const lengths=[...new Set([1,1+random(n),n])];
  const passes=[];
  const trace={dt:1,start:0,series};
  for(const length of lengths) {
    const t=monitor(program,trace,length-1);
    const values=[];
    for(const [id,cell] of t.cells) {
      const at=array(length,i=>{
        const entry=[encode(cell.low[i]),encode(cell.high[i])];
        assert.ok(entry[0]<=entry[1]);
        for (const [j,side] of ["low","high"].entries()) {
          const chain=explain(t,id,i,side);
          const terminal=chain.at(-1);
          if (terminal.pending) {
            assert.ok(terminal.tick>=length);
            assert.equal(Math.abs(entry[j]),101);
          } else {
            assert.ok(terminal.path && terminal.tick<length);
            const goal=t.cells.get(terminal.id).row;
            const d=goal.op==="lte" ? goal.limit-terminal.value : terminal.value-goal.limit;
            assert.strictEqual(terminal.side===side ? encode(d) : -encode(d),entry[j]);
          }
          witnesses++;
        }
        return entry;
      });
      values.push(at);
    }
    passes.push(values);
  }
  trials.push({series,rows,passes});
}
const child=spawnSync("python3",["-B","scripts/timing-oracle.py"],{
  input:JSON.stringify(trials),encoding:"utf8",timeout:120000,maxBuffer:524288
});
assert.equal(child.status,0,child.stderr);
Object.assign(results,JSON.parse(child.stdout));

const scale=20001;
const left=Float64Array.from({length:scale},(_,i)=>Math.sin(i*.03));
const start=performance.now();
for(let i=0;i<60;i++) until(left,left,i,100000000,-Infinity);
const ms=performance.now()-start;

// Held-out trials include a case with different counts under two deadlines.
const a=assemble(example("transfers"));
const simulations=[];
for (const contact of [12,13,14]) {
  const s=study(a,{exercise:"recurring",paired:true,axes:[{path:"primary.cooling.pack.contact",values:[contact]}],
    validation:[{"primary.cooling.fan":23}]});
  assert.equal(s.selected,1);
  assert.equal(s.confirmed,contact!==13);
  assert.equal(s.reducedTiming?.length??0,contact===13?6:0);
  s.trials.forEach((_,i)=>replayTimedCase(a,s,i));
  simulations.push({contact,confirmed:s.confirmed,lost:s.reducedTiming?.length??0,replayed:s.trials.length});
}
const lean=process.env.LEAN||"lean";
const proof=spawnSync(lean,["kernels/timing/Timing.lean"],{encoding:"utf8",timeout:60000});
assert.equal(proof.status,0,(proof.stdout??"")+(proof.stderr??proof.error));
assert.ok(!proof.stdout.includes("warning"));
console.log({windowChecks:tests,...results,witnesses,simulations,largeWindows:scale*60,kernelMs:Math.round(ms),
  proof:spawnSync(lean,["--version"],{encoding:"utf8"}).stdout.trim()});
