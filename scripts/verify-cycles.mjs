// Independent generalized Büchi comparison for all three-state arenas.
// Use a bit set solution on the ORIGINAL states. No extra memory or
// assumption about an ordering of the two goals in the reference solver.
// Run with node scripts/verify-cycles.mjs
import { createJiti } from "jiti";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {observe}=load("@/domain/studio/rotation");
const {matches}=load("@/domain/studio/protocol");
const {solveProgress,validPartition}=load("@/domain/studio/progress");
const bits=[1,2,4];
const pre=new Uint8Array(8);
function reachGoal(goal,region) {
  let inside=goal & pre[region] & region;
  for(;;) {
    const more=inside | (pre[inside]&region);
    if(more===inside) return inside;
    inside=more;
  }
}
function oracle(bad,x,y) {
  let region=7 ^ bad;
  for(;;) {
    const more=reachGoal(x,region) & reachGoal(y,region);
    if(more===region) return region;
    region=more;
  }
}
const test=(label,region,state=1,kind="recur")=>({id:label,kind,when:[{region,state,not:false}]});
const goals=[test("one",0),test("two",1)];
const rule=test("pulse",3,2);
const hazard=test("bad",2,1,"forbid");
const states=Array.from({length:3},()=>({terminal:false}));
const watch={goals,machines:[{index:4,states}]};
const actions=[{external:false},{external:true}];
const nodes=Array.from({length:9},(_,i)=>({
  state:Uint8Array.of(0,0,0,i%3,Math.floor(i/3)),terminal:false,out:[],incoming:[]
}));
const edges=[];
const search={network:{actions,rules:[rule,hazard]},nodes,edges,complete:true};
let arenas=0, cases=0, checks=0, wins=0, repeats=0;
const external=new Uint8Array(3),controlled=new Uint8Array(3),phases=new Uint8Array(9);
const count=Number(process.argv[2] || 3**9);
assert(Number.isInteger(count) && count>0 && count<=3**9);
for(let arena=0;arena<count;arena++) {
  let n=arena,empty=0;
  external.fill(0);
  controlled.fill(0);
  edges.length=0;
  for(const node of nodes) node.out.length=0;
  for(let u=0;u<3;u++) {
    for(let v=0;v<3;v++,n=Math.floor(n/3)) {
      if(!(n%3)) continue;
      const action=(n%3)-1;
      (action?external:controlled)[u]|=bits[v];
      for(let t=0;t<3;t++) {
        const from=u*3+t, edge={from,action,physical:v,to:0};
        nodes[from].out.push(edge);
        edges.push(edge);
      }
    }
    if(!(controlled[u]|external[u])) empty|=bits[u];
  }
  for(let stops=empty;;stops=(stops-1)&empty) {
    arenas++;
    // Marked terminals stutter. Unmarked deadlocks can never win.
    for(let s=0;s<8;s++) {
      let b=s&stops;
      for(let u=0;u<3;u++)
        if(external[u] ? !(external[u]&~s) : controlled[u]&s) b|=bits[u];
      pre[s]=b;
    }
    for(let i=0;i<3;i++) states[i].terminal=!!(stops&bits[i]);
    for(let x=0;x<8;x++) for(let y=0;y<8;y++) {
      for(let k=0;k<9;k++) {
        const {state,incoming}=nodes[k],u=state[4];
        incoming.length=0;
        nodes[k].terminal=states[u].terminal;
        state[0]=x>>u&1;
        state[1]=y>>u&1;
        phases[k]=u*3+observe(watch,k%3,state,matches);
      }
      for(const e of edges) {
        e.to=phases[3*e.physical+(e.from%3)];
        nodes[e.to].incoming.push(e);
      }
      for(let bad=0;bad<8;bad++) {
        cases++;
        const expected=oracle(bad,x,y);
        for(const {state} of nodes) state[2]=bad>>state[4]&1;
        for(const pref of ["direct","preserve"]) {
          const game=solveProgress(search,"pulse",undefined,pref);
          assert.equal(validPartition(search,rule,game.rank,game.removed),true);
          let mask=0;
          for(let u=0;u<3;u++) {
            if(game.rank[phases[3*u]]>=0) mask|=bits[u];
            if(!states[u].terminal) for(let t=0;t<3;t++) {
              repeats++;
              assert.equal(game.rank[3*u+t]>=0,!!(expected&bits[u]));
            }
          }
          if(mask!==expected) throw Error(JSON.stringify({arena,stops,x,y,bad,pref,expected,mask}));
          if(mask) wins++;
          checks++;
        }
      }
    }
    if(!stops) break;
  }
}
console.log(JSON.stringify({graphs:count,arenas,cases,checks,nonempty:wins,phaseChecks:repeats}));
