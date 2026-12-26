// @vitest-environment node
import { describe, it, expect } from "vitest";
import { assessEnvelope, compactEnvelope, proObligations } from "@/domain/cloud/envelope";
import { composeSystems } from "@/domain/cloud/hierarchy";
import { planOf, type PlanInput } from "@/domain/cloud/plan";
import { reserveTotal } from "@/domain/studio/capacity";

const build=(tasks:PlanInput["tasks"],budgetMicros=100)=>planOf({
  name:"Review contract",goal:"Hold the release until reviewed.",tasks,policy:{budgetMicros,attempts:2}
});
const task=(id:string,costMicros:number,needs:string[]=[])=>({id,title:"Private instruction "+id,costMicros,needs});
const diamond=build([task("common",11),task("left",19,["common"]),task("right",21,["common"])]);
const id="bp_"+"a".repeat(32);

describe("whole-project reservations",()=>{
  it("does not count a shared input twice and distinguishes a combined conflict",()=>{
    const r=assessEnvelope(diamond);
    expect(r).toMatchObject({first:1,funded:0,initial:{budgetMicros:51,leases:3},reserve:{budgetMicros:102,leases:6}});
    expect(r.paths[0].reserve).toMatchObject({ok:false,jointOnly:true,failedExits:[]});
    expect(r.paths[0].reserve.checks[0]).toMatchObject({margin:-2,witness:{total:102}});
    const lower=assessEnvelope(diamond,undefined,{budgetMicros:45,leases:4});
    expect(lower.first).toBe(0);
    expect(lower.paths[0].reserve.failedExits).toEqual(["left","right"]);
    const w=lower.paths[0].reserve.checks[0].witness!;
    expect(w.contributors.map(c=>c.task)).toEqual(["right","left"]);
    expect(compactEnvelope(lower).detail.reserve.checks[0].witnessCount).toBe(2);
    expect(()=>assessEnvelope(diamond,undefined,{budgetMicros:101})).toThrow(/ceiling/);
    expect(()=>assessEnvelope(diamond,undefined,{actions:-1})).toThrow();
    expect(()=>compactEnvelope(r,2)).toThrow(/path/);
  });
  it("chooses whole paths, charges a minimum majority or full vote cap and excludes local decisions",()=>{
    const plan=build([
      {...task("choice",5),routes:["accept","defer"],voteLimit:5},
      {...task("yes",30,["choice"]),when:{task:"choice",route:"accept"}},
      {...task("no",17,["choice"]),when:{task:"choice",route:"defer"}},
      {...task("finish",1,["yes","no"]),merge:["yes","no"]},
      {...task("approval",800,["finish"]),kind:"approval"},
      {...task("ship",2,["approval"]),effect:"external"}
    ]);
    const a=assessEnvelope(plan,undefined,{actions:1,reviews:1});
    expect(a).toMatchObject({total:2,first:2,funded:2,initial:{leases:6,budgetMicros:48},reserve:{leases:11,budgetMicros:94,actions:1,reviews:1}});
    expect(a.paths[1].reserve.total.budgetMicros).toBe(68);
    const b=assessEnvelope(plan,undefined,{reviews:0});
    expect(b.funded).toBe(0);
    expect(b.paths[0].initial.checks.at(-1)!.witness?.contributors[0].task).toBe("approval");
    const ruled=build([{...task("rule",7),kind:"rule",rule:{field:"case",op:"eq",value:"yes"},routes:["accept","defer"]},
      ...plan.tasks.slice(1).map(t=>({...t,needs:t.needs.map(n=>n==="choice"?"rule":n),when:t.when?{...t.when,task:"rule"}:undefined}))]);
    expect(assessEnvelope(ruled).reserve).toMatchObject({leases:5,budgetMicros:64});
    const pro=proObligations(plan,id,{},1,"reserve");
    expect(Object.keys(pro.nodes)).toHaveLength(12);
    expect(pro.nodes.t4_a1.requires).toEqual(["t2_a2"]);
    expect(pro.nodes.t3_a1).toBeUndefined();
    expect(JSON.stringify(pro)).not.toContain("Private instruction");
    expect(()=>proObligations(plan,id,{},0,"reserve")).toThrow(/route/);
  });
  it("counts separate instances, including disconnected components",()=>{
    const source={id,state:"published" as const,plan:diamond,pins:{},rev:1,createdAt:1,createdBy:"owner"};
    const {plan,hierarchy}=composeSystems({name:"Twice",goal:"Both",policy:{budgetMicros:150},
      wiring:{parts:["first","second"].map(k=>({id:k,version:id}))}},[source]);
    const r=assessEnvelope(plan,hierarchy);
    expect(r.reserve.budgetMicros).toBe(204);
    expect(r.paths[0].reserve.jointOnly).toBe(true);
    const critical=r.paths[0].reserve.checks[0].witness!;
    expect(new Set(critical.contributors.map(c=>c.path))).toEqual(new Set(["first","second"]));
    expect(critical.contributors).toHaveLength(4);
    const caseFile=proObligations(plan,id,{},1,"initial");
    expect(caseFile.nodes.t2_a1.requires).toEqual(["t1_a1"]);
    expect(caseFile.nodes.t5_a1.requires).toEqual(["t4_a1"]);
  });
});

describe("exact integer scaling",()=>{
  it("checks cost in native micro-units, even just below the payment boundary",()=>{
    const amount=2_147_483_648;
    expect(reserveTotal([amount,amount],2*amount-1)).toEqual({total:2*amount,limit:2*amount-1,fits:false,engine:"pion-wasm",scale:amount});
    expect(reserveTotal([amount,amount],2*amount).fits).toBe(true);
    expect(reserveTotal([amount,1],amount)).toMatchObject({fits:false,engine:"typescript"});
    expect(reserveTotal([0,0],0)).toMatchObject({fits:true,total:0});
    expect(()=>reserveTotal([Number.MAX_SAFE_INTEGER,1],5)).toThrow();
    expect(()=>reserveTotal([-1],5)).toThrow();
  });
  it("agrees with a big-integer sum across small, scaled and coprime cases",()=>{
    for(const unit of [1,10,1000000,2147483647,5000000001]) {
      for(let i=1;i<=80;i++) {
        const amounts=Array.from({length:i},(_,k)=>unit*(k%13+1));
        const n=amounts.reduce((v,t)=>v+BigInt(t),BigInt(0));
        for(const limit of [Number(n)-1,Number(n),Number(n)+1,7777]) {
          expect(reserveTotal(amounts,limit).fits).toBe(n<=BigInt(limit));
        }
      }
    }
  });
});
