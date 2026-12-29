import {checkTransfer} from "@/domain/cloud/shared-text";
import {assemble} from "@/domain/studio/assemble";
import {sameContent} from "@/domain/studio/composition";
import {type Book,type Propagation} from "@/domain/studio/format";
import {rework} from "@/domain/studio/examples/rework";
import {review,reopen,type Choice,type Proof} from "@/domain/studio/propagation/record";
import {coordinates} from "@/domain/studio/propagation/study";

export type Query={text:string}|{book:Book;plan?:Propagation;choice?:Choice};
export type Sheet={book:Book;states:Proof["coordinates"];controls:[string,number][];proof?:Proof;
  before?:Proof;example:boolean;invalid?:string};
export type Answer=Sheet|{issue:string};

export async function check(query:Query):Promise<Sheet>{
  const opened="text" in query?await reopen(query.text):undefined;
  const item=async():Promise<{model:ReturnType<typeof assemble>;proof?:Proof;before?:Proof;invalid?:string}>=>{
    if("text" in query)return opened!;
    checkTransfer(query.book);
    const model=assemble(query.book);
    if(!query.plan&&!query.choice){
      if(!model.book.propagation)return {model};
      try{return await review(model);}
      catch(e){return {model,invalid:e instanceof Error?e.message:"Check the plan."};}
    }
    return review(model,query.plan,query.choice);
  };
  const x=await item();
  const {model}=x;
  checkTransfer(model.book);
  const {proof}=x;
  return {book:model.book,states:proof?.coordinates??coordinates(model),controls:[...model.controls],proof,
    invalid:x.invalid,before:x.before,
    example:sameContent(model.book,assemble(rework()).book)};
}
export async function receive({data}:{data:{query:Query}}){
  let answer:Answer;
  try{answer=await check(data.query);}
  catch(e){answer={issue:e instanceof Error?e.message:"Could not check feedback."};}
  self.postMessage(answer);
}
