// @vitest-environment node
import { expect, it } from "vitest";
import { protocolSchema } from "@/domain/studio/format";
import { assemble } from "@/domain/studio/assemble";
import { deskBench } from "@/domain/studio/examples/desks";
import { assess, occurrences } from "@/domain/studio/interfaces/model";
import { pin,replay } from "@/domain/studio/interfaces/record";
import { propose, reviewCopy } from "@/domain/studio/interfaces/copy";

const a=assemble(deskBench());
const options={reference:"standard",candidate:"checked",relation:"peer" as const};

it("binds evidence to paths and source, retaining a checked proof or a replayable counterexample",async()=>{
  expect(occurrences(a)).toHaveLength(16);
  for (const candidate of ["express","checked","polling","review"]) {
    const report=assess(a,{...options,candidate});
    const file=(await pin(a,report))!;
    const recovered=await replay(a,JSON.stringify(file));
    expect(recovered.file).toEqual(file);
    expect(recovered.report.result.status).toBe(report.result.status);
    await expect(replay(a,JSON.stringify({...file,plan:{...options,candidate:"standard"}}))).rejects.toThrow();
    await expect(replay(a,JSON.stringify({...file,proof:{}}))).rejects.toThrow();
    await expect(replay(a,JSON.stringify({...file,external_action_authorized:true}))).rejects.toThrow();
    const draft=deskBench();
    draft.definitions[0].note+=" Changed";
    await expect(replay(assemble(draft),JSON.stringify(file))).rejects.toThrow(/source/);
  }
});
it("keeps equations, cost inputs and other occurrences and checks every containing boundary",async()=>{
  const source=deskBench();
  const root=source.definitions[0];
  root.parts.push({kind:"system",id:"other",name:"Other region",ref:"standard_desk"});
  // Only exercise the standard / checked / repeated positions on this fixture.
  root.parts=root.parts.filter((p)=>p.kind==="system" && ["standard","checked","other"].includes(p.id));
  root.links=[];root.ports=[];
  source.definitions=source.definitions.filter((d)=>d===root||d.id.startsWith("standard_")||d.id.startsWith("checked_"));
  const assembly=assemble(source);
  const r=assess(assembly, options);
  const review=reviewCopy(assembly,r);
  expect(review.reason).toBeUndefined();
  const file=(await pin(assembly,r))!;
  const copy=await propose(assembly,{plan:r.request,expected:file.expected});
  expect(review.boundaries.map((row)=>row.path)).toEqual(["standard",""]);
  expect(review.changed).toEqual(["standard.team.agent"]);
  const before=assembly.scopes.get("standard.team.agent")!.definition;
  const after=copy.scopes.get("standard.team.agent")!.definition;
  expect(after.parts).toEqual(before.parts);
  expect(after.protocol!.states).toHaveLength(4);
  expect(copy.scopes.get("other.team.agent")!.definition.protocol!.states).toHaveLength(3);
  expect(before.protocol!.states).toHaveLength(3);
  await expect(propose(assembly,{plan:{...r.request,candidate:"other"},expected:file.expected})).rejects.toThrow(/exact source/);
});
it("refuses changes an enclosing system can observe through its own state tests",()=>{
  const book = deskBench();
  book.definitions[0].protocol = protocolSchema.parse({
    initial:"watch", states:[{id:"watch",name:"Watching"}],
    transitions:[{on:"probe",external:true,from:"watch",to:"watch",when:[{path:"standard.team.agent",state:"open"}]}],
  });
  const assembly = assemble(book);
  const report = assess(assembly,options);
  expect(report.result.status).toBe("refines");
  const check = reviewCopy(assembly,report);
  expect(check.copy).toBeUndefined();
  expect(check.boundaries).toHaveLength(2);
  expect(check.reason).toMatch(/probe at the full system/);
});
it("allows a checked desk and keeps one-way, failed and overlapping changes as review only",()=>{
  const pass=reviewCopy(a,assess(a,options));
  expect(pass.reason).toBeUndefined();
  expect(pass.boundaries).toHaveLength(2);
  expect(reviewCopy(a,assess(a,{...options,candidate:"express"})).copy).toBeUndefined();
  expect(reviewCopy(a,assess(a,{...options,relation:"service"})).copy).toBeUndefined();
  expect(reviewCopy(a,assess(a,{...options,candidate:"standard.team"})).copy).toBeUndefined();
});
