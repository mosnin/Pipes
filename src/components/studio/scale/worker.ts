import {checkTransfer} from "@/domain/cloud/shared-text";
import {assemble} from "@/domain/studio/assemble";
import type {Book} from "@/domain/studio/format";
import {reopen,study,witness,type Report} from "@/domain/studio/scale/receipt";
import type {Request} from "@/domain/studio/scale/plan";

export type Ask={book:Book;request:Request}|{text:string}|{book:Book;report:Report;id:string};
export type Check=Awaited<ReturnType<typeof witness>>;
export type Answer={book:Book;report:Report}|{check:Check}|{issue:string}|{done:number;total:number};

export async function evaluate(x:Ask,progress?:(done:number,total:number)=>void){
  if("text" in x)return reopen(x.text,progress);
  checkTransfer(x.book);
  if("id" in x)return {check:await witness(assemble(x.book),x.report,x.id)};
  return {book:x.book,report:await study(assemble(x.book),x.request,progress)};
}
export async function receive({data}:{data:{query:Ask}}){
  let answer:Answer;
  try{answer=await evaluate(data.query,(done,total)=>self.postMessage({done,total}));}
  catch(e){answer={issue:e instanceof Error?e.message:"The joint study failed."};}
  self.postMessage(answer);
}
