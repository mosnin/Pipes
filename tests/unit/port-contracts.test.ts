// @vitest-environment node
import {expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {powertrain,conservation} from "@/domain/studio/examples/powertrain";
import {component,constant,read,book,input,output,mount,wire} from "@/domain/studio/examples/helpers";
import {sameContent,sourceOf} from "@/domain/studio/composition";
import {releaseId} from "@/domain/studio/release";
import {checkContracts} from "@/domain/studio/contracts/study";
import {certify,format,type Proof} from "@/domain/studio/contracts/proof";
import {inspectContracts,recordedContract} from "@/domain/studio/contracts/agent";
import {preview} from "@/domain/studio/contracts/change";
import {check} from "@/components/studio/contracts/worker";

const main=(p:Proof)=>p.checks.find(r=>r.rule.name==="Power balance")!;
const example=()=>assemble(powertrain());

it("locates a lost correlation, proves extrema and proposes a single checked relationship for both copies",async()=>{
  const a=example(),original=structuredClone(a.book);
  const r=await certify(a);
  expect(r).toMatchObject({status:"gap",counts:{verified:52,gap:1},installed:true,direct:true,composed:false});
  expect(r.nodes.map(n=>n.path)).toEqual(["","north","north.motor","north.gear","south","south.motor","south.gear"]);
  expect(main(r)).toMatchObject({
    boundary:{value:"126",margin:"-6",point:{a:"100",b:"20","north.shaft":"80","south.heat":"5"}},
    local:{value:"120",margin:"0"},installed:{value:"120",margin:"0"},
    difference:{direct:"120",parts:[{path:"south",amount:"1"},{path:"north",amount:"5"}]}
  });
  expect(main(r).boundary!.support.map(t=>t.weight)).toEqual(["21/20","1","1","1","1"]);
  expect(r.proposals).toMatchObject([{copies:2,definition:"drive",clause:{terms:{shaft:"1",heat:"1",supply:"-1"},max:"0"}}]);
  const edit={expected:r.expected,proposal:"p1"};
  const {proof,next}=await preview(a,edit);
  expect(proof).toMatchObject({status:"verified",counts:{verified:55,gap:0},direct:true,installed:true,composed:true});
  expect(main(proof).boundary?.value).toBe("120");
  expect(sameContent(a.book,original)).toBe(true);
  expect(proof.source).not.toEqual(r.source);
  expect((await certify(assemble(JSON.parse(sourceOf(next.book))))).expected).toBe(proof.expected);
  await expect(preview(next,edit)).rejects.toThrow("changed");
  await expect(preview(a,{...edit,proposal:"p9"})).rejects.toThrow("listed");
});
it("checks every copy including one with a different installed calibration",async()=>{
  const b=powertrain(),[plant,drive,,gear]=b.definitions;
  const north=plant.parts.find(p=>p.id==="north")!;
  if(north.kind!=="system")throw Error("Bad drive");
  north.settings={"gear.fraction":.055};
  gear.portContract!.ranges.waste=[0,4.4];gear.portContract!.provides![1].terms.feed=-.055;
  plant.portContract!.provides![0].max=121;
  const a=assemble(b),r=await certify(a);
  expect(r.proposals).toMatchObject([{definition:drive.id,active:["north"],clause:{max:"2/5"},copies:2}]);
  const {proof}=await preview(a,{expected:r.expected,proposal:"p1"});
  expect(proof.status).toBe("verified");
  expect(main(proof)).toMatchObject({boundary:{value:"604/5"},installed:{value:"602/5"}});
});
it("keeps implementation failures visible and does not assume the result of a failed child",async()=>{
  const {proof}=await check({book:powertrain(),gear:true});
  expect(proof).toMatchObject({status:"violation",counts:{violation:6,blocked:7},installed:false,direct:false});
  expect(proof.proposals).toHaveLength(0);
  expect(main(proof).boundary).toBeUndefined();
  expect(main(proof).installed).toMatchObject({value:"128",point:{a:"20",b:"100"}});
});
it("distinguishes a local failure from a configuration that the installation cannot reach",async()=>{
  const b=powertrain(),[plant,,motor]=b.definitions;
  plant.portContract!.ranges.a=[0,40];plant.portContract!.ranges.b=[0,40];
  motor.portContract!.ranges.useful=[0,50];
  const r=await certify(assemble(b));
  expect(r).toMatchObject({status:"local",installed:true,direct:false,composed:false});
  expect(r.checks.find(c=>c.scope==="north.motor"&&c.rule.name==="Power out maximum")).toMatchObject({
    local:{value:"80",margin:"-30"},installed:{value:"32",margin:"18"}
  });
  expect(r.proposals).toEqual([]);
});
it("rejects reciprocal input assumptions even when both child outputs happen to be fixed",()=>{
  const leaf=component("leaf","Controller","Test scope",[constant("sense","Input",1),constant("fix","Signal",1)],[],
    [input("sense","Input"),output("fix","Output")]);
  leaf.portContract={ranges:{sense:[0,1],fix:[1,1]}};
  const pair=component("pair","Pair","Test scope",[mount("left","Left","leaf"),mount("right","Right","leaf"),
    read("total","Sum","left.fix + right.fix")],[wire("left.fix","right.sense"),wire("right.fix","left.sense")],
    [output("total","Sum")]);
  pair.portContract={ranges:{total:[0,2]}};
  expect(()=>checkContracts(assemble(book(1,1,"s",pair,leaf)))).toThrow(/Circular use/);
});
it("refuses vacuous, missing, unknown or nonlinear declarations",()=>{
  const test=(change:(d:ReturnType<typeof powertrain>["definitions"])=>void)=>{
    const b=powertrain();change(b.definitions);checkContracts(assemble(b));
  };
  expect(()=>test(([p])=>{p.portContract!.requires![0].max=-1;})).toThrow("No feasible");
  expect(()=>test(([p])=>{delete p.portContract;})).toThrow("Declare a port contract");
  expect(()=>test(([p])=>{delete p.portContract!.ranges.b;})).toThrow("range");
  expect(()=>test(([p])=>{p.portContract!.requires![0].terms.ghost=1;})).toThrow("Unknown port");
  expect(()=>test(([p])=>{p.portContract!.requires![0].terms.heat=1;})).toThrow("only use inputs");
  expect(()=>test(([p])=>{p.portContract!.provides![0].terms={a:1};})).toThrow("mention an output");
  const d=component("gain","Control","Test scope",[constant("u","Input",1),constant("v","Gain",1),read("y","Output","u*v")],[],[input("u","Input"),input("v","Gain"),output("y","Output")]);
  d.portContract={ranges:{u:[0,1],v:[0,1],y:[0,1]}};
  expect(()=>checkContracts(assemble(book(1,1,"s",d)))).toThrow(/affine/);
  d.parts[2]=constant("y","Output",1,"kW");
  d.portContract.provides=[{name:"Output ceiling",terms:{u:-1,y:1},max:0}];
  expect(()=>checkContracts(assemble(book(1,1,"s",d)))).toThrow(/one unit/);
});
it("rebuilds imported evidence from source and rejects tampering, including the proof weights",async()=>{
  const {book,proof:report,example}=await check({book:powertrain()});
  const data={format,book,report,expected:report.expected};
  const open=()=>check({text:JSON.stringify(data)});
  expect(example).toBe(true);
  expect((await open()).proof).toEqual(report);
  main(report).boundary!.support[0].weight="1";
  await expect(open()).rejects.toThrow("report changed");
  data.report=await certify(assemble(book));
  book.definitions[0].portContract!.provides![0].max=119;
  await expect(open()).rejects.toThrow("report changed");
  await expect(check({book,gear:true})).rejects.toThrow("original");
});
it("binds manual edits to both source and result and pages evidence under the new identity",async()=>{
  const a=example(),source=await releaseId(a.book);
  const spec=structuredClone(a.book.definitions[0].portContract!);
  spec.provides![0].max=126;
  const edit={source,definitions:{plant:spec}};
  const before=await certify(a);
  const next=await inspectContracts(a,{edit});
  if(!("expected" in next))throw Error("Missing result");
  expect(next).toMatchObject({status:"verified",draft_only:true});
  const saved=await recordedContract(a,{edit,checked:next.expected});
  expect((await certify(saved)).expected).toBe(next.expected);
  expect(main(before).rule.max).toBe("120");
  await expect(recordedContract(a,{edit,checked:before.expected})).rejects.toThrow("changed");
  await expect(preview(saved,edit)).rejects.toThrow("different source");
  await expect(inspectContracts(a,{show:"checks",edit,expected:before.expected})).rejects.toThrow("changed");
  expect(await inspectContracts(a,{show:"ports",definition:"plant"},0,1)).toMatchObject({source,total:4,next:1,items:[{id:"a",range:[0,100]}]});
  expect(await inspectContracts(a,{show:"checks",edit,expected:next.expected},before.checks.indexOf(main(before)),1)).toMatchObject({total:53,items:[{limit:"126"}]});
});
it("follows a gap down two more levels and replays any prefix of the proof",async()=>{
  const a=assemble(conservation()),base=await certify(a);
  const edit={expected:base.expected,refine:8};
  const short=await preview(a,{...edit,refine:2});
  expect(short.track).toMatchObject({stop:"step_limit",limit:2});
  expect(short.proof).toMatchObject({status:"gap",counts:{verified:56,gap:2},direct:true,installed:true,composed:false});
  const full=await preview(a,edit);
  expect(full.proof).toMatchObject({status:"verified",counts:{verified:62},direct:true,installed:true,composed:true});
  expect(full.track).toMatchObject({stop:"verified",start:base.expected,finish:full.proof.expected});
  expect(full.track!.steps.map(s=>[s.definition,s.before,s.after,s.counts.gap])).toEqual([
    ["drive","126","120",1],["drive","0","-80",2],["motor","100","80",2],["gear","80","0",0]]);
  expect(full.track!.steps.slice(0,2)).toEqual(short.track!.steps);
  const sequel=await preview(short.next,{expected:short.proof.expected,refine:8});
  expect(sequel.proof.expected).toBe(full.proof.expected);
  expect(sequel.track!.steps).toEqual(full.track!.steps.slice(2));
  for(const d of a.book.definitions){
    const changed=full.next.book.definitions.find(x=>x.id===d.id)!;
    expect({...changed,portContract:d.portContract}).toEqual(d);
    expect(changed.portContract!.ranges).toEqual(d.portContract!.ranges);
    expect(changed.portContract!.requires).toEqual(d.portContract!.requires);
    const count=d.portContract!.provides?.length??0;
    expect(changed.portContract!.provides?.slice(0,count)).toEqual(d.portContract!.provides);
  }
  await expect(preview(a,{...edit,refine:17})).rejects.toThrow("proposal");
  await expect(preview(a,{...edit,refine:0})).rejects.toThrow("proposal");
  await expect(preview(a,{...edit,proposal:"p1"})).rejects.toThrow("proposal");
  await expect(preview(full.next,{...edit,expected:full.proof.expected})).rejects.toThrow("gap");
  await expect(preview(short.next,edit)).rejects.toThrow("changed");
});
it("binds replay steps to the file, source, candidate and stop condition",async()=>{
  const a=assemble(conservation()),base=await certify(a);
  const {book,proof:report,refinement}=await check({book:a.book,edit:{expected:base.expected,refine:8}});
  const data={format,book,report,expected:report.expected,refinement:refinement!};
  const open=()=>check({text:JSON.stringify(data)});
  expect((await open()).refinement).toEqual(refinement);
  data.refinement.track.steps[1].after="-90";
  await expect(open()).rejects.toThrow("steps changed");
  data.refinement.track.steps[1].after="-80";
  data.refinement.edit.refine=1;
  await expect(open()).rejects.toThrow("steps changed");
  data.refinement.edit.refine=8;
  data.refinement.origin.definitions[0].name="Changed";
  await expect(open()).rejects.toThrow("changed");
});
it("preserves a demonstrated violation and rejects replacement by a circular proof",async()=>{
  const bad=await check({book:powertrain(),gear:true});
  await expect(preview(assemble(bad.book),{expected:bad.proof.expected,refine:3})).rejects.toThrow("gap");
  const a=assemble(conservation()),base=await certify(a);
  await expect(inspectContracts(a,{show:"refinements",expected:base.expected})).rejects.toThrow("refinement edit");
  const edit={refine:8,expected:base.expected};
  const {proof}=await preview(a,edit);
  expect(await inspectContracts(a,{show:"refinements",edit,expected:proof.expected},2,1)).toMatchObject({
    total:4,stop:"verified",next:3,items:[{check:expect.stringMatching(/^k/),definition:"motor",copies:2,step:3}]});
});
