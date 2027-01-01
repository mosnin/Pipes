import {checkTransfer} from "@/domain/cloud/shared-text";
import type {Book} from "@/domain/studio/format";
import {assemble} from "@/domain/studio/assemble";
import {certify,preview,reopen,type Input,type Proof,type Selection} from "@/domain/studio/reach/record";

export type Query={text:string}|{book:Book;input?:Input}|{book:Book;choice:Selection};
export type Sheet={book:Book;proof:Proof;before?:Proof};
export type Answer=Sheet|{issue:string};

export async function check(query:Query):Promise<Sheet>{
  if("text" in query){
    const {model,proof}=await reopen(query.text);
    return {book:model.book,proof};
  }
  checkTransfer(query.book);
  const a=assemble(query.book);
  if("choice" in query){
    const {model,proof,before}=await preview(a,query.choice);
    checkTransfer(model.book);
    return {book:model.book,proof,before};
  }
  return {book:a.book,proof:await certify(a,query.input)};
}
export async function receive({data}:{data:{query:Query}}){
  let answer:Answer;
  try{answer=await check(data.query);}
  catch(e){answer={issue:e instanceof Error?e.message:"Could not check load histories."};}
  self.postMessage(answer);
}
