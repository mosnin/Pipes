#!/usr/bin/env node
// Offline planning. This process has no network or credential dependency.
import {createJiti} from "jiti";
import {readFileSync} from "node:fs";

const load=createJiti(import.meta.url);
const fail=()=>{throw Error("invalid_input");};
async function request(){
  const chunks=[];
  let size=0;
  for await(const chunk of process.stdin){
    if((size+=chunk.byteLength)>524288)fail();
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
async function compare(){
  const {declaration,discovery,plan,detail,...other}=await request();
  if(Object.keys(other).length||!declaration||!plan||
     !["task","read"].includes(plan.mode)||typeof plan.includeChanges!=="boolean"||
     !Array.isArray(plan.required)||plan.required.some(v=>typeof v!=="string")||
     Object.keys(plan).sort().join(",")!=="includeChanges,limit,mode,required"||
     detail!==undefined&&typeof detail!=="boolean")fail();
  const book=JSON.parse(readFileSync(new URL("../integrations/fabric1/catalog.json",import.meta.url),"utf8")).assignments;
  const {assess}=await load.import("../src/domain/product/contracts/impact.ts");
  const {readDeclaration,readDiscovery}=await load.import("../src/domain/product/contracts/evidence.ts");
  const {portfolio}=await load.import("../src/domain/product/contracts/portfolio.ts");
  const now=Date.now();
  const file=await readDeclaration(declaration,now);
  const listing=discovery===undefined?undefined:await readDiscovery(discovery,book,now);
  const impact=assess(book,file,listing);
  const result=portfolio(impact,book,plan);
  const {best,blocked,exact,upper,baseline,needed,states}=result;
  const evidence=listing?{source:listing.source,checkedAt:listing.checkedAt,matched:listing.matched}:
    {source:"declaration_only"};
  const output={
    format:"fabric1.installation-plan.v1",comparison:file.reference,manifest_aligned:impact.aligned,
    observed_at:file.at,source:file.source,accounts:file.accounts,service:file.service,discovery:evidence,
    plan,baseline,needed,blocked,exact,upper,states,
    definitions:best?.definitions,additional:best?.adds.length,changes:best?.changes,descriptorBytes:best?.bytes,
    external_action_authorized:false
  };
  if(detail){
    output.skills=best?.adds;
    output.coverage=impact.totals;
    output.definitionsReviewed=best?.definitions.map(tool=>{
      const {effect,requires,declared,seen}=impact.tools.find(t=>t.name===tool);
      return {tool,effect,requires,declared,seen};
    });
    output.contracts=file.sections;
    output.frontier=result.bestAt?.map(v=>v?.adds.length??null);
  }
  console.log(JSON.stringify(output));
  process.exitCode=blocked?1:0;
}
if(process.argv.slice(2).length){
  process.stderr.write("Read a JSON object on stdin with declaration, optional discovery, plan and optional detail. See docs/product/installation-coverage.md.\n");
  process.exitCode=process.argv[2]==="--help"?0:2;
}else{
  try{await compare();}
  catch{
    console.error(JSON.stringify({error:"invalid_installation_request",external_action_authorized:false}));
    process.exitCode=2;
  }
}
