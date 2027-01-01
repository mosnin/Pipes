// @vitest-environment node
import {expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {example} from "@/domain/studio/examples";
import {study} from "@/domain/studio/study";
import {craneSearch} from "@/domain/studio/examples/crane-search";
import {effects} from "@/domain/studio/architecture/effects";

const a=assemble(example("crane"));
const fixed=(ranks:string[],trials=ranks.length+1)=>({...craneSearch,synthesis:{...craneSearch.synthesis,trials,ranks}});

it("screens exactly the requested affordable ranks and preserves the original clocks",()=>{
  const original=study(a,craneSearch);
  const chosen=study(a,fixed(["2","6","8","9","11","15","17","26"]));
  expect(chosen.search).toMatchObject({evaluated:9,complete:false,total:"27",affordable:"27"});
  expect(chosen.candidates[chosen.selected].architecture).toMatchObject({rank:"17",indices:[2],cost:6});
  expect(chosen.confirmed).toBe(true);
  for(const row of chosen.trials){
    const rank=Number(chosen.candidates[row.candidate].architecture!.rank);
    expect(original.trials.find(t=>t.candidate===rank&&t.phase===row.phase&&t.scenario===row.scenario)).toEqual({...row,candidate:rank});
  }
  const full=effects(original,a.book.family!),sub=effects(chosen,a.book.family!);
  expect(sub.interaction).toBeCloseTo(full.interaction!,12);
  expect(sub.rows.map(r=>r.average)).toEqual(full.rows.map(r=>r.average));
},30000);
it("refuses an unpriced, ambiguous or reordered choice before running anything",()=>{
  for(const bad of [["0"],["27"],["01"],["1","1"],["19","2"],["-1"],[" 2"],[],["1e1"]]){
    expect(()=>study(a,fixed(bad))).toThrow();
  }
  expect(()=>study(a,fixed(["2"],6))).toThrow();
  expect(()=>study(a,fixed(["7".repeat(3000)]))).toThrow();
});
