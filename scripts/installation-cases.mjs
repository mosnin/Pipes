// Enumerate a fixed, public reference and small pinned skill sets.
// Outputs no session, environment, customer data, credentials or claims.
import {createJiti} from "jiti";
import {readFileSync} from "node:fs";
const load=createJiti(import.meta.url);
const read=p=>JSON.parse(readFileSync(p,"utf8"));
const {assess}=load("../src/domain/product/contracts/impact");
const {observe}=load("../src/domain/product/contracts/evidence");
const {portfolio}=load("../src/domain/product/contracts/portfolio");
const baseline=read("src/domain/product/contracts/pipes-2026-12-22.json");
const book=read("integrations/fabric1/catalog.json").assignments;
const report=await observe(baseline,{at:1,source:"baseline",accounts:"unchecked",service:"unchecked"});
const impact=assess(book,report);
const choices=[[],["plan-repairs"],["observe-a-handoff"],["test-dispatch-windows","rehearse-a-transition"],
  ["analyze-reliability","plan-repairs"],["run-handoff-observer","observe-a-handoff"]];
for(const required of choices)for(const includeChanges of [false,true])for(const mode of ["task","read"]){
  const q={required,includeChanges,mode,limit:12};
  const result=portfolio(impact,book,q);
  console.log(JSON.stringify({q,result}));
}
