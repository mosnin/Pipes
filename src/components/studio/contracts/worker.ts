import {z} from "zod";
import {checkTransfer} from "@/domain/cloud/shared-text";
import {assemble} from "@/domain/studio/assemble";
import {sameContent} from "@/domain/studio/composition";
import {powertrain} from "@/domain/studio/examples/powertrain";
import {fail,type Book} from "@/domain/studio/format";
import type {Track} from "@/domain/studio/contracts/refine";
import {preview,stamp,refineEdit,type Edit} from "@/domain/studio/contracts/change";
import {certify,format,MAX_BYTES,type Proof} from "@/domain/studio/contracts/proof";

export type Query={text:string}|{book:Book;edit?:Edit;gear?:boolean};
export type Sheet={proof:Proof;book:Book;example:boolean;refinement?:{origin:Book;edit:Extract<Edit,{refine:number}>;track:Track}};
export type Answer=Sheet|{issue:string};
const file=z.strictObject({format:z.literal(format),book:z.unknown(),expected:stamp,report:z.unknown(),
  refinement:z.strictObject({origin:z.unknown(),edit:refineEdit,track:z.unknown()}).optional()});

export async function check(q:Query):Promise<Sheet>{
  let book:Book;
  let proof:Proof;
  let refinement:Sheet["refinement"];
  if("text" in q){
    if(new TextEncoder().encode(q.text).length>MAX_BYTES+1024*1024)fail("This contract file exceeds 3 MiB including models and refinement steps.");
    const data=file.safeParse(JSON.parse(q.text));
    if(!data.success)fail("Open an exported port contract report.");
    checkTransfer(data.data.book);
    const a=assemble(data.data.book);
    const review=data.data.refinement;
    if(review){
      checkTransfer(review.origin);
      const start=assemble(review.origin);
      const result=await preview(start,review.edit);
      if(!result.track||!sameContent(result.track,review.track)||!sameContent(a.book,result.next.book))
        fail("The refinement steps changed. Recheck the original model.");
      refinement={origin:start.book,edit:review.edit,track:result.track};
      proof=result.proof;
    }else proof=await certify(a);
    if(proof.expected!==data.data.expected||!sameContent(data.data.report,proof))
      fail("The report changed. Recheck the original model before using its findings.");
    book=a.book;
  }else{
    checkTransfer(q.book);
    const a=assemble(q.book);
    if(q.gear){
      if(q.edit||!sameContent(a.book,assemble(powertrain()).book))fail("Use the original Twin powertrain for this test.");
      const b=structuredClone(a.book);
      const south=b.definitions.find(d=>d.id===b.root)!.parts.find(p=>p.id==="south");
      if(south?.kind!=="system")fail("Missing the south drive.");
      south.settings={"gear.fraction":.15};
      const changed=assemble(b);
      book=changed.book;proof=await certify(changed);
    }else if(q.edit){
      const next=await preview(a,q.edit);
      book=next.next.book;proof=next.proof;
      if("refine" in q.edit&&next.track)refinement={origin:a.book,edit:q.edit,track:next.track};
    }else{
      book=a.book;proof=await certify(a);
    }
  }
  checkTransfer(book);
  return {book,proof,example:sameContent(book,assemble(powertrain()).book),...(refinement?{refinement}:{})};
}
export async function receive({data}:{data:{query:Query}}){
  let answer:Answer;
  try{answer=await check(data.query);}
  catch(e){answer={issue:e instanceof Error?e.message:"Port analysis failed."};}
  self.postMessage(answer);
}
