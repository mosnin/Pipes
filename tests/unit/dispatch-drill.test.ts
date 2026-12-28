// @vitest-environment node
import {expect,it} from "vitest";
import {exercise,original,rehearsal,count} from "@/domain/cloud/providers/rehearsal";
import {HISTORY,signal} from "@/domain/cloud/metrics";
import {stages} from "@/domain/cloud/providers/guard-metrics";

it("runs the actual review and dispatch transitions and recovers without mutating history",()=>{
  const older=rehearsal();
  const sample=exercise(older,{...original,blocked:0});
  expect(older.state.closed).toHaveLength(2);
  expect(older.state.closed[0].guards).toMatchObject({claim:{commands:40,stopped:0},begin:{commands:40,stopped:8,missing:8},renew:{commands:32,stopped:0}});
  expect(older.state.closed[0].errors).toBe(0);
  expect(signal(older.state)?.topic).toBe("issue");
  expect(sample.state.closed[0].condition).toBe("clear");
  expect(signal(sample.state)?.topic).toBe("completed");
  expect(JSON.stringify(sample)).not.toMatch(/reviewer|publisher|gmail|Sample approval/);
});

it("separates unavailable from unverified and counts a fallback as progress across a full sweep",()=>{
  let session=rehearsal();
  for(const stage of stages)for(const reason of ["missing","unverified"] as const)
    for(const fallback of [false,true])for(const blocked of [0,1,3,4,8,20,39,40]){
      const spec={stage,reason,fallback,blocked};
      session=exercise(session,spec);
      const r=session.state.closed[0];
      const stops=stage==="claim"&&fallback?0:blocked;
      for(const [k,target] of stages.entries()){
        const affected=target===stage;
        const commands=count-(k>stages.indexOf(stage)?blocked:0);
        if(!commands){expect(r.guards?.[target]).toBeUndefined();continue;}
        expect(r.guards?.[target]).toEqual({commands,granted:commands-(affected?blocked:0),
          unverified:affected&&reason==="unverified"?blocked:0,missing:affected&&reason==="missing"?blocked:0,
          stopped:affected?stops:0,diverted:affected?blocked-stops:0});
      }
      expect(r.condition).toBe(stops>=4?"holds":"clear");
    }
  expect(session.history).toHaveLength(HISTORY);
  expect(session.state.closed).toHaveLength(HISTORY);
  expect(session.history[0].number).toBe(98);
});
