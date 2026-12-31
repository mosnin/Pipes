// @vitest-environment node
import {expect,it,vi} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {example} from "@/domain/studio/examples";
import * as local from "@/domain/studio/modes/study";
import {inspect} from "@/domain/studio/scale/agent";
import {inspectExample} from "@/lib/mcp/example-cases";

it("reuses only complete local grids of bundled examples and rebuilds each enclosing decision",async()=>{
  const run=vi.spyOn(local,"compute");
  try{
    await expect(inspectExample("sdm_confidential",{})).rejects.toThrow("built-in");
    await expect(inspectExample("unknown",{})).rejects.toThrow("built-in");
    await inspectExample("twin",{show:"quote"});
    expect(run).not.toHaveBeenCalled();
    const first=await inspectExample("twin",{});
    if(!("total" in first&&"fit" in first&&typeof first.fit==="object"&&"expected" in first))throw new Error("Missing summary");
    expect(run).toHaveBeenCalledTimes(1);
    expect(first.total).toBe("36");
    const pass=structuredClone(first);
    first.fit.count="0";
    // Change the previously returned study too. Neither is a reference
    // to the retained example, and a read cannot alter the next read.
    run.mock.results[0].value.rows.length=0;
    const request={observed:{"alpha.west.load":35}};
    const narrowed=await inspectExample("twin",{request});
    expect(narrowed).toMatchObject({selected:"12"});
    await expect(inspectExample("twin",{request,expected:pass.expected})).rejects.toThrow("changed");
    expect(await inspectExample("twin",{})).toEqual(pass);
    expect(run).toHaveBeenCalledTimes(1);
    // Private copies must run independently, including byte-for-byte copies.
    const copy=assemble(example("twin"));
    expect(await inspect(copy,{request})).toEqual(narrowed);
    expect(await inspect(copy,{})).toEqual(pass);
    expect(run).toHaveBeenCalledTimes(3);
    // Another built-in example uses the same yard definitions with
    // different resource reservations. It needs its own grid.
    await inspectExample("region",{request:{limits:{grid:1490}}});
    expect(run).toHaveBeenCalledTimes(4);
  }finally{
    run.mockRestore();
  }
},30000);
