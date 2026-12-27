// Run from the repository root with Node 22+, Python with NumPy, Lean 4.37.1,
// and a local Structures Pro checkout. No account or network access required.
import {strict as assert} from "node:assert";
import {spawnSync} from "node:child_process";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {createJiti} from "jiti";

const get=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {assemble}=get("@/domain/studio/assemble");
const {example}=get("@/domain/studio/examples");
const {evaluate}=get("@/domain/studio/evaluate");
const {supplyPlan}=get("@/domain/studio/resilience/seed");
const {study}=get("@/domain/studio/study");
const {evidence}=get("@/domain/studio/evidence");
const {minimumCover,regressionScreen,screenRequest}=get("@/domain/studio/resilience/screen");
const {screenProof}=get("@/domain/studio/resilience/proof");
const structures=resolve(process.env.STRUCTURES_PRO||"../structures-pro");
const revision="f9c4c305f0c88eae3a4449331f23eb204b286c36";
const git=(...args)=>spawnSync("git",["-C",structures,...args],{encoding:"utf8"}).stdout.trim();
assert.equal(git("rev-parse","HEAD"),revision);
assert.equal(git("status","--porcelain","--","structures"),"");
const lean=process.env.LEAN||"lean";
const seed=402612;
let state=seed;
const draw=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/2**32);
const list=(count,fn)=>Array.from({length:count},(_,i)=>fn(i));
const dir=mkdtempSync(join(tmpdir(),"fabric1-screens-"));
let proofs=0,refutations=0;

function verify(input,success=true) {
  const path=join(dir,"Screen.lean");
  writeFileSync(path,input);
  const result=spawnSync(lean,[path],{encoding:"utf8",timeout:60000});
  if(result.error)throw result.error;
  const out=result.stdout+result.stderr;
  if (success) {
    assert.equal(result.status,0,out);
    assert.match(out,/depends on axioms: \[propext, Classical.choice, Quot.sound\]/);
    assert.doesNotMatch(out,/sorry|native_decide|ofReduceBool/);
    proofs++;
  } else {
    assert.ok(result.status!==0 && /decide.*(?:false|failed)/is.test(out),out);
    refutations++;
  }
}

const examples=[],screens=[];
try {
  const plan=assemble(example("supply"));
  const initial=supplyPlan(plan),report=evaluate(plan);
  for(let i=0;i<24;i++) {
    const request=structuredClone(initial);
    if(i>=1&&i<=3) {
      if(i===1)request.resilience.priority="peak";
      if(i===2)request.resilience.priority="tail";
      if(i===3)request.resilience.challenge.rounds=1;
    }
    if(i>=4) {
      const rate=()=>Number((.65+draw()*1.2).toFixed(4));
      request.axes[0].values[1]=rate();
      request.axes[1].values[0]=rate();
      request.axes[2].values[1]=rate();
      request.resilience.limit=1.2+draw()*2.5;
      request.resilience.band=.035+draw()*.09;
      const mix=Array.from({length:4},()=>2*draw()-1);
      const delta=mix.map(x=>x*10/Math.hypot(...mix));
      request.resilience.validation=[delta,delta.map(x=>-x)];
    }
    const result=study(plan,request);
    const packet=await evidence(plan,report,result);
    const screen=regressionScreen(result);
    if(!i) {
      verify(screenProof(result));
      const quick=study(plan,screenRequest(result));
      assert.equal(quick.confirmed,false);
      assert.equal(quick.trials.length,screen.simulations);
      assert.deepEqual(regressionScreen(quick).rejected,screen.rejected);
      // Both an incomplete set and a sufficient but redundant set must fail.
      for(const chosen of ["[(1,3)]","[(3,7),(4,7)]"])
        verify(screenProof(result).replace(":= [(3,7)]",":= "+chosen),false);
    }
    examples.push({packet,screen});
  }
  for(const [n,m] of [[64,1],[1,32],[2,32],[3,21],[4,16],[5,12],[6,10],[7,9],[8,8]]) {
    const trials=list(n*m,i=>({candidate:i%n,scenario:Math.floor(i/n),phase:"finer",
      pair:{ok:i%n!==Math.floor(i/n)%n}}));
    verify(screenProof({trials,resilience:{},candidates:list(n,()=>({})),spec:{design:list(m,()=>({})),resilience:{}}}));
  }
  for(let i=0;i<2048;i++) {
    const n=1+Math.floor(draw()*15);
    const m=1+Math.floor(draw()*Math.min(12,Math.floor(64/n)));
    const rows=list(m,()=>BigInt(Math.floor(draw()*2**n)));
    screens.push({n,screen:minimumCover(rows,n)});
  }
} finally {rmSync(dir,{recursive:true,force:true});}

const py=spawnSync("python3",["-B",resolve("scripts/resilience-oracle.py"),structures],{
  input:JSON.stringify({examples,screens}),encoding:"utf8",maxBuffer:16*1024*1024,
  env:{...process.env,OPENBLAS_NUM_THREADS:"1",OMP_NUM_THREADS:"1"}
});
if(py.status!==0)throw Error(py.stderr||py.error||"Reference failed.");
const {packet:p,screen}=examples[0];
console.log(JSON.stringify({
  format:"fabric1.resilience-study.v1",seed,source:p.models[0].revision,structures:revision,
  lean:spawnSync(lean,["--version"],{encoding:"utf8"}).stdout.trim(),proofs,refutations,
  searches:examples.length,simulations:examples.reduce((n,row)=>n+row.packet.resilience.simulations,0),
  sample:{selected:p.selected,confirmed:p.confirmed,simulations:p.resilience.simulations,
    rounds:p.resilience.history.map(({candidate,peak,added})=>({candidate,peak,added})),screen},
  reference:JSON.parse(py.stdout)
},null,2));
