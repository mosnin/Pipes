import type {Book} from "@/domain/studio/format";
import {assemble} from "@/domain/studio/assemble";
import {analyze,type Request,type Study} from "@/domain/studio/diagnosis/model";
import {pin,restore,type File} from "@/domain/studio/diagnosis/record";
import {verifyOptimum} from "@/domain/studio/diagnosis/verify";

export type Query={plan:Request}|{text:string};
export type Ready={result:Study;file:File};
export type Answer=Ready|{issue:string};

export async function execute(book:Book,q:Query):Promise<Ready>{
  const a=assemble(book);
  if("text" in q)return restore(a,q.text);
  const result=analyze(a,q.plan);
  verifyOptimum(result);
  return {result,file:await pin(a,result)};
}
export const receive=async({data}:{data:{book:Book;query:Query}})=>{
  let answer:Answer;
  try{answer=await execute(data.book,data.query);}
  catch(e){answer={issue:e instanceof Error?e.message:"Could not check the test plan."};}
  self.postMessage(answer);
};
