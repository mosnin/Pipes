import type {Book} from "@/domain/studio/format";
import {assemble} from "@/domain/studio/assemble";
import {checkTransfer} from "@/domain/cloud/shared-text";
import {circuits,type Circuits} from "@/domain/studio/wiring/circuits";
import type {Request} from "@/domain/studio/wiring/compile";

export type Answer=Circuits|{issue:string};
export function receive({data}:{data:{book:Book;request:Request;rank:number}}){
  let result:Answer;
  try{
    checkTransfer(data.book);
    result=circuits(assemble(data.book),data.request,data.rank);
  }catch(e){result={issue:e instanceof Error?e.message:"Could not trace this layout."};}
  self.postMessage(result);
}
