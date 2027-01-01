import { assemble } from "@/domain/studio/assemble";
import type { Book, Recourse } from "@/domain/studio/format";
import { pin, propose, restore, type File } from "@/domain/studio/recourse/record";
import { search, type Search } from "@/domain/studio/recourse/search";

export type Query =
  | { kind:"solve"; plan?:Recourse; inspect?:string }
  | { kind:"restore"; text:string }
  | { kind:"save"; file:File };
export type Ready = {file:File;result:Search};
export type Answer = {kind:"ready";data:Ready} | {kind:"save";book:Book} | {kind:"issue";message:string};
const reply=(answer:Answer)=>self.postMessage(answer);
export const receive = async({data}:{data:{book:Book;query:Query}})=>{
  try{
    const a=assemble(data.book), q=data.query;
    if(q.kind==="save")return reply({kind:"save",book:(await propose(a,q.file)).book});
    if(q.kind==="restore")return reply({kind:"ready",data:await restore(a,q.text)});
    const result=search(a,q.plan??a.book.recourse??{signals:[]},q.inspect);
    reply({kind:"ready",data:{result,file:await pin(a,result)}});
  }catch(error){
    reply({kind:"issue",message:error instanceof Error?error.message:"Could not compare the signal plans."});
  }
};
