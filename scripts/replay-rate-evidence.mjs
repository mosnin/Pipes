// Emit synthetic exposures and interval endpoints for the independent
// replay. The Python oracle integrates the physical states separately.
import {createJiti} from "jiti";
import {resolve} from "node:path";
import {tallyClocks} from "../integrations/fabric1/clocks.mjs";

const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {assemble}=load("@/domain/studio/assemble");
const {inferenceService}=load("@/domain/studio/examples/inference");
const {incident}=load("@/domain/studio/repairs/example");
const {indexModel}=load("@/domain/studio/repairs/model");
const {clockExample}=load("@/domain/studio/repairs/rates/example");
const {reviewRates}=load("@/domain/studio/repairs/rates/review");
const {interval}=load("@/domain/studio/repairs/rates/confidence");
const {identify}=load("@/domain/studio/repairs/advice");
const a=assemble(inferenceService()),x=indexModel(a,"",incident());
const {ref}=await identify(a,"",x);
for(const drift of [false,true]){
  const log=clockExample(ref,drift),evidence=await tallyClocks(log);
  const response=await reviewRates(x,ref,evidence);
  console.log(JSON.stringify({log,response}));
}
for(const n of [0,1,2,3,8,17,50,101,114,420,1000,3001,9999,100000]){
  for(const hours of [1/3600000,1/60,.25,1,2,10,17,100,345.46274,8760,1e6,16e6]){
    for(const groups of [2,6,12,48]){
      for(const q of [.9,.95,.99]){
        console.log(JSON.stringify({n,hours,groups,q,...interval(n,hours,groups,q)}));
      }
    }
  }
}
