// Cross-check the fully observed special case against the separate existing
// progress game. Also measure whether a dispatcher can omit the readings.
import { createJiti } from "jiti";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const j=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {EXAMPLES}=j("@/domain/studio/examples");
const {assemble}=j("@/domain/studio/assemble");
const {explore}=j("@/domain/studio/states");
const {targets,solveProgress}=j("@/domain/studio/progress");
const {check}=j("@/domain/studio/watch/check");
const {plant}=j("@/domain/studio/watch/plant");
for(const e of EXAMPLES){
  const a=assemble(e.build());
  if(!a.network)continue;
  const g=explore(a);
  for(const rule of targets(g)){
    const base=solveProgress(g,rule.id);
    const record={example:e.id,rule:rule.id,states:g.nodes.length,sensors:g.network.regions.length,edges:g.edges.length};
    if(!g.complete||base.status==="unknown"){
      console.log(JSON.stringify({...record,reason:"source incomplete"}));
      continue;
    }
    const p=plant(g,rule.id);
    const full=check(p,{fields:p.fields,events:[]});
    const blind=check(p,{fields:[],events:[]});
    if(full.status!=="unknown")assert.equal(full.status==="ready",base.rank[0]>=0,e.id+" "+rule.id);
    if(blind.status==="ready")assert.ok(base.rank[0]>=0,e.id+" blind cannot beat full");
    function one(t){
      if(t.status==="unknown")return {status:t.status,reason:t.reason};
      return {status:t.status,positions:t.arena.nodes.length,rows:t.device?.memory.length,worst:t.review?.worst};
    }
    console.log(JSON.stringify({...record,base:base.rank[0]>=0,full:one(full),blind:one(blind)}));
  }
}
