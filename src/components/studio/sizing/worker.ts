import {assemble,type Assembly} from "@/domain/studio/assemble";
import type {Book} from "@/domain/studio/format";
import {sizeSystem,witness,type Witness} from "@/domain/studio/sizing/inspect";
import {sizingStudy} from "@/domain/studio/sizing/study";
import type {Summary} from "@/domain/studio/sizing/solve";
import {study,type Study} from "@/domain/studio/study";
import type {Setup} from "./config";

type Work={kind:"solve";book:Book;setup:Setup;requested?:string}|{kind:"inspect"|"verify";rank:string;screen?:boolean};
export type Ready={summary:Summary;assignment:Witness};
export type Response={kind:"ready";report:Ready}|{kind:"assignment";value:Witness}|{kind:"verified";value:Study}|{kind:"error";error:string};
const send=(v:Response)=>self.postMessage(v);

let state:{a:Assembly;setup:Setup;report:ReturnType<typeof sizeSystem>}|undefined;
self.onmessage=({data}:{data:Work})=>{
  try{
    if(data.kind==="solve"){
      const a=assemble(data.book);
      const report=sizeSystem(a,data.setup.policy);
      state={a,report,setup:data.setup};
      const assignment=data.requested?witness(report.tree,data.requested):report.best??witness(report.tree,"0");
      send({kind:"ready",report:{summary:report.summary,assignment}});
      return;
    }
    if(!state)throw Error("Recalculate the library first.");
    const {a,report,setup}=state;
    if(data.kind==="inspect")send({kind:"assignment",value:witness(report.tree,data.rank)});
    else send({kind:"verified",value:study(a,sizingStudy(setup.policy,data.rank,data.screen?{...setup.cases,validation:[]}:setup.cases))});
  }catch(err){
    send({kind:"error",error:err instanceof Error?err.message:"Check the model and the sizing policy."});
  }
}
