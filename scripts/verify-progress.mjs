// Exhaustively compare the game to direct enumeration of every control
// subset on three states. The oracle uses transitive closure and cycles,
// not ranks, attraction, SCC decomposition or game fixed points.
// node scripts/verify-progress.mjs [--requirements]
// Optional second census adds required and prohibited controlled edges.
import { createJiti } from "jiti";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const { solveProgress, validPartition, retains, progressTrace }=load("@/domain/studio/progress");
const bits=[1,2,4];
const row=(arcs,i)=>(arcs >>> (3*i)) & 7;
const requirements=process.argv.includes("--requirements");
if(process.argv.length!==(requirements ? 3 : 2)) throw Error("Use --requirements or omit flags.");
const radix=requirements ? 5 : 3;
let graphs=0,cases=0,policies=0,checks=0,visits=0,best=0;
function closure(arcs,mask) {
  const m=bits.map((b,i)=>mask&b ? row(arcs,i)&mask : 0);
  for(let k=0;k<3;k++) for(let i=0;i<3;i++) if(m[i]&bits[k]) m[i]|=m[k];
  return m;
}
function mark(test) {
  let t=0;
  for(let i=0;i<3;i++) if(test(i)) t|=bits[i];
  return t;
}

// Every maximal play must avoid unsafe states and unexpected stops.
// A bad infinite play exists exactly when a reachable directed cycle
// (including a self-loop) avoids all goals. A terminal must be a goal.
function oracle(arcs,term,goal,bad) {
  const direct=closure(arcs,7);
  const without=closure(arcs,7^goal);
  const fatal=bad | mark(i=> (without[i]&bits[i]) || (!row(arcs,i) && !(term&goal&bits[i])));
  return mark(i=>!((direct[i]|bits[i]) & fatal));
}
// Precompute the 3-state oracle once, avoiding millions of allocations.
const table=new Uint8Array(8*8*8*512);
for(let term=0;term<8;term++) for(let goal=0;goal<8;goal++) for(let bad=0;bad<8;bad++) {
  for(let arcs=0;arcs<512;arcs++) table[((term*8+goal)*8+bad)*512+arcs]=oracle(arcs,term,goal,bad);
}

const goalRule={id:"point",kind:"recur",when:[{region:0,state:1,not:false}]};
const badRule={id:"hazard",kind:"forbid",when:[{region:1,state:1,not:false}]};
let most;
for(let index=0;index<radix**9;index++) {
  if(requirements && index%100000===0) console.error(index,"/",radix**9,"edge assignments");
  let v=index,controlled=0,mandatory=0,banned=0;
  const obligations={keep:new Set(),cut:new Set()};
  const actions=[],edges=[];
  const nodes=bits.map(()=>({out:[],incoming:[],state:new Uint8Array(2)}));
  for(let k=0;k<9;k++) {
    const digit=v%radix;
    v=Math.floor(v/radix);
    if(!digit) continue;
    if(digit===1) controlled|=1<<k;
    if(digit===2 || digit===3) mandatory|=1<<k;
    if(digit===4) banned|=1<<k;
    const e={from:Math.floor(k/3),to:k%3,action:actions.length,bit:1<<k};
    if(digit===3) obligations.keep.add(e);
    if(digit===4) obligations.cut.add(e);
    actions.push({external:digit===2});
    nodes[e.from].out.push(e);
    nodes[e.to].incoming.push(e);
    edges.push(e);
  }
  const terms=requirements ? obligations : undefined;
  const g={nodes,edges,network:{actions,rules:[goalRule,badRule]},complete:true};
  const empty=mark(i=>!nodes[i].out.length);
  for(let term=empty;;term=(term-1)&empty) {
    graphs++;
    for(let i=0;i<3;i++) nodes[i].terminal=!!(term&bits[i]);
    for(let goal=0;goal<8;goal++) for(let bad=0;bad<8;bad++) {
      cases++;
      const base=((term*8+goal)*8+bad)*512;
      let expect=0;
      for(let opt=controlled;;opt=(opt-1)&controlled) {
        expect|=table[base+(mandatory|opt)];
        policies++;
        if(!opt) break;
      }
      for(let i=0;i<3;i++) {
        nodes[i].state[0]=(goal>>i)&1;
        nodes[i].state[1]=(bad>>i)&1;
      }
      for(const pref of ["direct","preserve"]) {
        const p=solveProgress(g,"point",undefined,pref,terms);
        if(p.passes>best) {best=p.passes;most={index,term,goal,bad};}
        assert.equal(mark(i=>p.rank[i]>=0),expect);
        assert(validPartition(g,goalRule,p.rank,p.removed,terms));
        let policy=mandatory;
        for(const e of edges) {
          if(retains(p,e)) policy|=e.bit;
          else if(p.rank[e.from]>=0) assert(!(mandatory&e.bit));
        }
        assert.equal(banned&policy,0);
        assert.equal(table[base+policy],expect);
        if(pref==="preserve") {
          assert(p.detours.complete);
          for(const e of edges) if(p.rank[e.from]>=0 && !((policy|banned)&e.bit)) {
            // No remaining single edge can be added while preserving the
            // winning set at every state, including off the initial path.
            assert.notEqual(table[base+(policy|e.bit)],expect);
          }
        }
        for(let i=0;i<3;i++) {
          const path=progressTrace(g,p,i);
          for(const e of path.moves) assert(!(banned&e.bit));
          if(p.rank[i]>=0) {
            assert.equal(p.target[path.end],1);
            if(p.rank[i]>0) assert.equal(path.moves.length,p.rank[i]);
          } else {
            assert.notEqual(path.stop,"checkpoint");
            if(path.stop==="cycle") for(const e of path.moves.slice(path.repeats)) assert(!p.target[e.from]);
          }
          visits++;
        }
        checks++;
      }
    }
    if(!term) break;
  }
}
assert.equal(graphs,(radix**3+1)**3);
assert.equal(policies,((radix+1)**3+1)**3*64);
assert.equal(cases,graphs*64);
assert.equal(checks,cases*2);
assert.equal(visits,checks*3);
console.log(JSON.stringify({radix,graphs,cases,policies,checks,visits,maxPasses:best,most}));
