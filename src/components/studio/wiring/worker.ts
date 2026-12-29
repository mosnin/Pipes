import {checkTransfer} from "@/domain/cloud/shared-text";
import {assemble} from "@/domain/studio/assemble";
import type {Book} from "@/domain/studio/format";
import type {Request} from "@/domain/studio/wiring/compile";
import {openFile,type Report} from "@/domain/studio/wiring/contingency";
import {certify,preview,type Proof} from "@/domain/studio/wiring/record";

export type Query={text:string}|{book:Book;request:Request;check?:{expected:string;rank:number}};
export type Sheet={book:Book;proof:Proof;report?:Report;preview?:{book:Book;rank:number;checked:string}};
type Progress={done:number;total:number};
export type Answer=Sheet|Progress|{issue:string};

export async function evaluate(query:Query,progress?:(done:number,total:number)=>void):Promise<Sheet>{
  if("text" in query){
    const {model,proof,report}=await openFile(query.text,progress);
    return {book:model.book,proof,report};
  }
  checkTransfer(query.book);
  const a=assemble(query.book);
  if(query.check){
    const {book,checked,report}=await preview(a,{request:query.request,...query.check});
    checkTransfer(book);
    return {book:a.book,proof:report,preview:{book,checked,rank:query.check.rank}};
  }
  return {book:a.book,proof:await certify(a,query.request,progress)};
}

export async function receive({data}:{data:{query:Query}}){
  let result:Answer;
  try{result=await evaluate(data.query,(done,total)=>self.postMessage({done,total}));}
  catch(e){result={issue:e instanceof Error?e.message:"Could not evaluate the wiring."};}
  self.postMessage(result);
}
