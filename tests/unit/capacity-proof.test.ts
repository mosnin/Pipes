import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {assemble} from "@/domain/studio/assemble";
import {regionalGrid} from "@/domain/studio/examples/regional-grid";
import {twinYards} from "@/domain/studio/examples/twin-yards";
import {inspect} from "@/domain/studio/scale/agent";
import {jointProof,ledger,proofSummary,render} from "@/domain/studio/scale/lean";
import {study} from "@/domain/studio/scale/receipt";

const a=assemble(regionalGrid(2,1));
const request={budget:6,prices:{grid:3,reserve:2}};
const testCase=study(a,request);

describe("portable capacity arithmetic",()=>{
  it("derives the same source from a checked report and a compact numeric ledger",async()=>{
    const report=await testCase,code=jointProof(report),data=ledger(report);
    expect(code.startsWith(readFileSync("kernels/structure/Joint.lean","utf8"))).toBe(true);
    expect(code).toBe(render(JSON.parse(JSON.stringify(data))));
    expect(code).toContain("theorem optimal (p : Point)");
    expect(code).toContain("theorem nested");
    expect(code).toContain("theorem withinLimits");
    expect(code).toContain("theorem feasible");
    expect(code).not.toMatch(/\b(sorry|axiom|admit|native_decide|unsafe|partial)\b/);
    expect(code).not.toContain(a.book.definitions[0].name);
    const summary=await proofSummary(report);
    expect(summary).toMatchObject({claim:"least_cost_maximum",source_sha256:createHash("sha256").update(code).digest("hex"),
      bytes:Buffer.byteLength(code),totals:report.buckets.length});
    expect(summary).not.toHaveProperty("ledger");
    expect((await proofSummary(report,true)).ledger).toEqual(data);
  });

  it("only lets an agent retrieve evidence for the pinned study",async()=>{
    const report=await testCase,query={expected:report.expected,request};
    const summary=await inspect(a,{...query,show:"proof"});
    expect(summary).toMatchObject({...await proofSummary(report),expected:report.expected,draft_only:true,external_action_authorized:false});
    expect(summary).not.toHaveProperty("ledger");
    await expect(inspect(a,{show:"proof",request})).rejects.toThrow();
    await expect(inspect(a,{...query,show:"ledger",request:{budget:7}})).rejects.toThrow();
    await expect(inspect(a,{...query,show:"ledger"},1)).rejects.toThrow();
    const packet=await inspect(a,{...query,show:"ledger"});
    expect(packet).toMatchObject({...summary,ledger:ledger(report)});
    expect(JSON.stringify(packet)).not.toContain("import Std");
  });

  it("omits price comparisons for fixed limits and supports the empty and zero-pool cases",async()=>{
    for(const book of [regionalGrid(2,1),twinYards()]){
      const model=assemble(book);
      const s=await study(model);
      const q=await study(model,{observed:{[s.signals[0].path]:10000}});
      expect(q.buckets).toHaveLength(0);
      for(const report of [s,q]){
        const code=jointProof(report);
        expect(code).toContain("theorem withinLimits");
        expect(code).not.toContain("theorem optimal");
        expect((await proofSummary(report)).claim).toBe("coverage");
      }
    }
  });

  it("fails closed on text interpolation, duplicate rows, invalid dimensions and larger trees",async()=>{
    const s=await testCase,d=ledger(s);
    for(const patch of [
      {source:s.source+"\n#eval true"},{expected:"fx_0"},{fit:"1\nexample : True := by trivial"},
      {held:"-1"},{base:[]},{tree:[]},{tree:[[2,"1","0","0","1"]]},{tree:[...d.tree,...d.tree]},
      {totals:[[[0],"1"]]},{totals:[d.totals[0],d.totals[0]]},{totals:[[[0,0],"0"]]},
      {spend:[3,[0,1],0]},{spend:[3,[1],1]},
      {totals:Array(321).fill([[0,1],"1"])},{sourceText:"x"}
    ]) {
      expect(()=>render({...d,...patch})).toThrow();
    }
  });

  it("finds a rival when an affordable increase beats an altered recommendation",async()=>{
    const q=await study(a,{budget:20}),d=ledger(q);
    expect(BigInt(d.fit)).toBeGreaterThan(BigInt(d.baseline));
    expect(()=>render({...d,chosen:d.base,fit:d.baseline,spend:[20,[1,1],0]})).toThrow(/optimum/);
  });
});
