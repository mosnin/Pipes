// Serialized inputs for the independent ordered-partition verifier.
import { createJiti } from "jiti";
import { resolve } from "node:path";
const loader=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const load=key=>loader.import("../src/domain/studio/"+key+".ts");
const { orderPlan }=await load("contributions/orders");
const { compile }=await load("transitions/waves");
const { search }=await load("transitions/solver");
const { assemble }=await load("assemble");
const { changeover }=await load("examples/changeover");
const { design,solve,campusRequest }=await load("transitions/run");

let seed=72891;
function n(choices){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return (seed>>>4)%choices;}
function send(g,facts,report){
  const {plan,rule}=g;
  const {levels,status,steps,best,first,guarantee,hazard,total,meets,unresolved}=report;
  const {hierarchy,factors,masks}=plan;
  console.log(JSON.stringify({factors,hierarchy,masks:masks.map(Number),rule,facts,
    expected:{levels,status,steps,best,first,guarantee,hazard,total,meets,unresolved}}));
}
const a=assemble(changeover());
for(const hierarchy of ["flat","nested"])for(const [agents,bound,goal] of [
  [4,0,"fastest"],[4,0,"reserve"],[4,4,"fastest"],[6,0,"fastest"],[6,5,"fastest"]
]){
  const d=design(a,{spec:{...campusRequest.spec,hierarchy},rule:{agents,bound,goal}});
  const r=solve(a,d);
  send(d.g,r.facts,r.schedule);
}
const paths=["pump.a.drive","pump.a.grid","pump.b.drive","pump.b.grid","cell.a","cell.b","signal"];
for(let i=0;i<168;i++){
  const size=i<4?7:i<24?6:2+n(4);
  const hierarchy=i%2?"flat":"nested";
  const names=paths.slice(0,size);
  const plan=orderPlan(names,hierarchy);
  const workers=Object.fromEntries(names.map(x=>[x,1+n(2)]));
  const agents=1+n(7),before=[],apart=[];
  for(let j=0;j<size;j++)for(let k=j+1;k<size;k++){
    const r=n(11);
    if(r===0)before.push([names[j],names[k]]);
    if(r===1)apart.push([names[j],names[k]]);
  }
  const rule={agents,bound:n(9)-4,workers,before,apart,
    ...(i%3===0?{rounds:1+n(size)}:{}),
    direction:n(2)?"maximum":"minimum",goal:n(2)?"reserve":"fastest"};
  const g=compile(plan,rule);
  const facts=plan.masks.map((_,j)=>{
    const state=n(10);
    const kind=j>=2&&state<2?state?"failed":"unresolved":"measured";
    const value=j<2?(rule.direction==="minimum"?9:-9):n(17)-8;
    return {kind,value,coarse:value+n(3)-1};
  });
  send(g,facts,search(g,facts));
}
