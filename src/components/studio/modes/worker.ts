import {checkTransfer} from "@/domain/cloud/shared-text";
import {assemble} from "@/domain/studio/assemble";
import type {Book} from "@/domain/studio/format";
import {reopen,study,type Report} from "@/domain/studio/modes/receipt";
import type {Request} from "@/domain/studio/modes/study";

export type Ask={book:Book;request:Request}|{text:string};
export type Answer={book:Book;report:Report}|{issue:string}|{done:number;total:number};

export async function evaluate(x:Ask,progress?:(done:number,total:number)=>void){
  if("text" in x)return reopen(x.text,progress);
  checkTransfer(x.book);
  return {book:x.book,report:await study(assemble(x.book),x.request,progress)};
}
export async function receive({data}:{data:{query:Ask}}){
  let answer:Answer;
  try{answer=await evaluate(data.query,(done,total)=>self.postMessage({done,total}));}
  catch(e){answer={issue:e instanceof Error?e.message:"The installed study failed."};}
  self.postMessage(answer);
}
