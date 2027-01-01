// Fixed numerical examples only. Run from the repo root after npm ci.
import {createJiti} from "jiti";
import {resolve} from "node:path";
import {writeFileSync} from "node:fs";
import assert from "node:assert/strict";

const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {assemble}=load("@/domain/studio/assemble");
const {example,blank}=load("@/domain/studio/examples");
const {book,component,mount}=load("@/domain/studio/examples/helpers");
const {certificate}=load("@/domain/studio/reservation/review");
const {reservationProof}=load("@/domain/studio/reservation/proof");
const write=(name,src)=>writeFileSync(resolve(process.argv[2],name+".lean"),src,{flag:"wx",mode:0o600});
const make=async(name,model,minimum,id=model.pools[0].id,amount)=>{
  const data=await certificate(assemble(model),id,amount);
  assert.equal(data.experiment.minimum,minimum);
  const proof=reservationProof(data);
  write(name,proof);
  return proof;
};
const reject=(name,src,a,b)=>{
  assert.equal(src.split(a).length,2);
  write("Bad"+name,src.replace(a,b));
};

const grid=await make("Grid",example("region"),97);
const reserve=await make("Reserve",example("region"),31,"reserve");
const lab=await make("Complete",example("lab"),null);
const over=await make("Over",example("research"),0);
await make("Inputs",example("pumping"),null);
const top=blank("Single node");
top.pools=[{id:"p",name:"One",unit:"slots",limit:2147483647}];
await make("Any",top,null);
const wide=book(1,1,"hour",component("site","Warehouse","Capacity",
  Array.from({length:4},(_,i)=>mount("w"+i,"Group "+i,"group"))),
  component("group","Group","Instances",Array.from({length:399},(_,i)=>mount("b"+i,"Batch "+i,"line"))),
  component("line","Assembly","Charge",[]));
wide.pools=[{id:"p",name:"Local",unit:"slots",limit:100000}];
await make("Wide",wide,1588);
const too=structuredClone(wide);
too.definitions[2].reservations=[{pool:"p",own:2147483647,mode:"concurrent"}];
await make("Huge",too,0);

// One schedule has seven fixed units and one free slot. Another
// schedule has four free slots but no fixed demand.
const system=book(1,1,"hour",
  component("yard","Yard","Single bay",[mount("a","First","paid"),mount("b","Second","free")]),
  component("paid","First choice","Fixed cost",[mount("c","Optional","job")]),
  component("free","Second choice","Open slots",Array.from({length:3},(_,i)=>mount("c"+i,"Slot "+i,"job"))),
  component("job","Job","One reservation",[]));
system.pools=[{id:"slots",name:"Tools",unit:"slots",limit:10}];
system.definitions[0].reservations=[{pool:"slots",own:0,mode:"exclusive"}];
system.definitions[1].reservations=[{pool:"slots",own:7,mode:"concurrent"}];
const joint=await make("Switch",system,4,"slots",3);
await make("Single",system,1,"slots",4);
await make("Safe",system,null,"slots",2);

// These changes must fail under the kernel. The last changes just the
// upper bound on the allowed count in the no_smaller proof.
reject("Coverage",grid,"omitted resource = 184","omitted resource = 183");
reject("Peak",lab,"peak resource = 1 :=","peak resource = 2 :=");
reject("Allowance",grid,"def allowance : Nat := 0","def allowance : Nat := 1");
reject("Count",reserve,"def count : Nat := 31","def count : Nat := 30");
reject("Limit",over,over.match(/def budget : Nat := [0-9]+/)[0],"def budget : Nat := 15");
reject("Request",reserve,"def request : Nat := 1","def request : Nat := 2");
reject("Exclusion",joint,"fewer (k := count - 1)","fewer (k := count)");
