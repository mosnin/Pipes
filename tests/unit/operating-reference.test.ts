// @vitest-environment node
import {execFileSync} from "node:child_process";
import {expect,it} from "vitest";
import {assemble} from "@/domain/studio/assemble";
import {heatLoop} from "@/domain/studio/examples/heat-loop";
import {book,component,stock,flow,constant,mount,outside,carry} from "@/domain/studio/examples/helpers";
import {checkLimits} from "@/domain/studio/invariance/solve";
import {inherited} from "@/domain/studio/invariance/declarations";

type Oracle={
  case:string[];endpoints:number;worst:Record<string,string>;best:Record<string,string>;
  low:string;high:string;euler:string;possible:boolean;failures:string[];
};
it("agrees on every extreme, both range ends and the step with an independent full-box calculation",()=>{
  const runs:Oracle[]=JSON.parse(execFileSync("python3",["-B","scripts/verify-operating-limits.py"],{encoding:"utf8",timeout:30000}));
  expect(runs).toHaveLength(10);
  const a=assemble(heatLoop());
  for(const run of runs){
    const [pump,ambient,east,west]=run.case.map(Number);
    const {spec}=inherited(a);
    spec.settings.pump=pump;
    const inputs=new Map(spec.inputs.map(q=>[q.path,q]));
    inputs.get("ambient")!.hi=ambient;
    inputs.get("hall.east.efficiency")!.lo=east;
    inputs.get("hall.west.efficiency")!.lo=west;
    const r=checkLimits(a,spec);
    expect(r.work.globalCorners).toBe(String(run.endpoints));
    expect(r.work.corners).toBe(118);
    expect(r.failures.sort()).toEqual(run.failures);
    for(const kind of ["worst","best"] as const)
      expect(Object.fromEntries(r.rows.map(row=>[row.id,String(row[kind].margin)]))).toEqual(run[kind]);
    expect(String(r.euler.ceiling)).toBe(run.euler);
    expect(String(r.window?.lo)).toBe(run.low);
    expect(String(r.window?.hi)).toBe(run.high);
    expect(r.window?.possible).toBe(run.possible);
  }
},40000);

it("checks 96 mounted queues with independent inputs without enumerating 2^192 global corners",()=>{
  const cell=component("team","Team","Net rate is signed",[
    outside(),constant("load","Load",3,"job/hour"),stock("queue","Queue",5,"job"),
    constant("rate","Service rate",.5,"1/hour"),flow("net","Net load","load - rate * queue", "job/hour")
  ],carry("outside","net","queue"));
  cell.operating={stocks:[{path:"queue",lo:0,hi:10}],inputs:[{path:"load",lo:0,hi:5}]};
  const region=component("region","Region","Each region has eight teams.",
    Array.from({length:8},(_,i)=>mount("team"+i,"Team "+i,"team")));
  const root=component("world","Global service","Twelve regions.",
    Array.from({length:12},(_,i)=>mount("region"+i,"Region "+i,"region")));
  const a=assemble(book(2,.25,"hour",root,region,cell));
  const r=checkLimits(a,inherited(a).spec);
  expect(r.status).toBe("holds");
  expect(r.rows).toHaveLength(384);
  expect(r.work).toMatchObject({globalCorners:(1n<<192n).toString(),corners:576});
  expect(String(r.euler.ceiling)).toBe("2");
  const spec=inherited(a).spec;
  spec.inputs.find(c=>c.path==="region10.team6.load")!.hi=5.01;
  const bad=checkLimits(a,spec);
  expect(bad.failures).toEqual(["rate/region10.team6.queue/upper"]);
  expect(bad.euler.ceiling?.n).toBe(0n);
});
