// @vitest-environment node
import {describe,expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {shiftingService} from "@/domain/studio/examples/shifting";
import {pin} from "@/domain/studio/recourse/record";
import {search} from "@/domain/studio/recourse/search";
import {compileRound} from "@/domain/cloud/signals/compile";
import {groups} from "@/domain/cloud/signals/protocol";
import {evaluate,routeModel,simulator,type Scenario} from "@/domain/cloud/evaluation";
import {timeline} from "@/domain/cloud/stress/timeline";
import {namespaceTask} from "@/domain/cloud/hierarchy";
import {planOf,type Plan} from "@/domain/cloud/plan";

const a=assemble(shiftingService()), file=await pin(a,search(a));
const load=(hold:number)=>compileRound({book:a.book,id:file.source},
  {source:file.source,inspect:file.inspect,expected:file.expected,hold});
const base=await load(.25);
function nest(plan:Plan,count:number,serial=false){
  return planOf({...plan,policy:{...plan.policy,budgetMicros:10000000},tasks:Array.from({length:count},(_,i)=>{
    const map=new Map(plan.tasks.map(t=>[t.id,"p"+i+"_"+t.id] as const));
    return plan.tasks.map(t=>{
      const task=namespaceTask(t,map);
      if(i&&serial&&!t.needs.length)task.needs=task.waitOnly=["p"+(i-1)+"_review"];
      return task;
    });
  }).flat()});
}
describe("signal lifetime in paired simulations",()=>{
  it("checks all cases against the oldest successful sample using an independent unbounded timeline",()=>{
    let expired=0,completed=0,failed=0,duplicates=0;
    for(const serial of [false,true]){
      const plan=nest(base,2,serial);
      const rounds=groups(plan);
      const windows=[60000,120000,200000,400000];
      const policies=windows.map(ms=>{
        const copy=structuredClone(plan);
        for(const g of groups(copy))for(const t of g.samples)t.signal.freshMs=ms;
        return simulator(copy);
      });
      for(const parallelism of [1,3,8])for(const profile of ["normal","slow","outage"] as const)for(let seed=1;seed<=36;seed++){
        const policy={parallelism,attempts:2},scenario:Scenario={seed,profile};
        const walk=timeline(plan,policy,scenario,1);
        if(walk.rows.some(row=>row.attempt>1))duplicates++;
        const spans=rounds.flatMap(g=>{
          const successful=walk.rows.filter(row=>g.samples.some(t=>row.task===t.id)&&row.state==="done");
          const gate=walk.rows.find(row=>row.task===g.review.id&&row.state==="done");
          return successful.map(row=>({start:row.start,end:gate?.end??walk.result.elapsedMs}));
        });
        for(const [k,simulate] of policies.entries()){
          const result=simulate(policy,scenario);
          const deadline=Math.min(...spans.filter(r=>r.end-r.start>windows[k]).map(r=>r.start+windows[k]+1));
          if(Number.isFinite(deadline)){
            expect(result.freshness?.expired).toBeTruthy();
            expect(result.elapsedMs).toBe(deadline);
            expect(result.reason).toBe("deadline");
            expired++;
          }else if(walk.result.reason==="passed"){
            const room=Math.min(...spans.map(r=>windows[k]-(r.end-r.start)));
            expect(result.freshness).toEqual({reviewed:2,marginMs:room});
            expect(result.reason).toBe("passed");
            expect(result.elapsedMs).toBe(walk.result.elapsedMs);
            completed++;
          }else failed++;
        }
      }
    }
    expect(duplicates).toBeGreaterThan(0);
    expect(completed).toBeGreaterThan(0);
    expect(expired).toBeGreaterThan(0);
    expect(expired+completed+failed).toBe(2592);
  },30000);
  it("honors the last valid millisecond and closes each reviewed round independently",()=>{
    const plan=nest(base,2,true);
    const input={seed:18,profile:"normal" as const};
    const settings={parallelism:3,attempts:2};
    const trace=timeline(plan,settings,input,1);
    const [first]=groups(plan);
    const start=Math.min(...trace.rows.filter(row=>first.samples.some(t=>row.task===t.id)&&row.state==="done").map(r=>r.start));
    const end=trace.rows.find(r=>r.task===first.review.id&&r.state==="done")!.end;
    for(const t of first.samples)t.signal.freshMs=end-start;
    const ok=simulator(plan)(settings,input);
    expect(ok).toMatchObject({reason:"passed",freshness:{reviewed:2,marginMs:0}});
    expect(ok.elapsedMs).toBeGreaterThan(end);
    for(const t of first.samples)t.signal.freshMs--;
    const late=timeline(plan,settings,input,1);
    expect(late.result).toMatchObject({reason:"deadline",elapsedMs:end,task:first.review.id,
      freshness:{expired:first.review.id,reviewed:0}});
    expect(late.rows.every(r=>r.end<=end)).toBe(true);
  });
  it("withholds publication evidence when the required hold leaves too little time to review",async()=>{
    const brief=await load(.49999);
    const options={seed:3231,trials:96,rounds:4};
    const bad=evaluate(brief,options),good=evaluate(base,options);
    expect(bad).toMatchObject({verdict:"hold",model:"fabric-scheduler-signals-v1",control:{
      passed:0,freshness:{expired:96,reviewedPasses:0,p05MarginMs:null},failures:{"signal_expired/review":96}
    }});
    expect(good.control.freshness?.p05MarginMs).toBeGreaterThan(0);
    expect(good.control.freshness?.expired).toBe(0);
    expect(good.control.freshness?.reviewedPasses).toBe(good.control.passed);
    expect(evaluate(brief,options)).toEqual(bad);
    expect(routeModel(planOf({name:"Simple",goal:"Check",tasks:[{id:"one",title:"Read"}]}))).toBe("fabric-scheduler-v2");
  });
  it("allows an entire round to wait on an optional branch but rejects partially activated rounds",()=>{
    const copy=structuredClone(base);
    const tasks=()=>{
      const order={id:"route",title:"Choose",routes:["on","off"]};
      const gate={id:"active",title:"Pick a service",needs:["route"],when:{task:"route",route:"on"}};
      const bypass={id:"bypass",title:"Skip this service",needs:["route"],when:{task:"route",route:"off"}};
      return [order,gate,bypass,...copy.tasks];
    };
    const ready=copy.tasks.filter(t=>!t.needs.length);
    ready[0].needs=ready[0].waitOnly=["active"];
    expect(()=>planOf({...copy,tasks:tasks()})).toThrow("complete signal round");
    for(const t of ready)t.needs=t.waitOnly=["active"];
    const routed=planOf({...copy,tasks:tasks()});
    const play=simulator(routed),input:Scenario={seed:18,profile:"normal"};
    expect(play(base.policy,input,1).freshness?.reviewed).toBe(0);
    expect(play(base.policy,input,0).freshness?.reviewed).toBe(1);
  });
});
