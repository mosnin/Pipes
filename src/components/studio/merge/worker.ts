import {z} from "zod";
import {assemble} from "@/domain/studio/assemble";
import {fail,type Book} from "@/domain/studio/format";
import {checkTransfer} from "@/domain/cloud/shared-text";
import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {resolutionFields} from "@/domain/studio/merge/contract";
import {scan,type Review} from "@/domain/studio/merge/review";
import {explore,type Study} from "@/domain/studio/merge/search";
import {searchSchema,type Menu} from "@/domain/studio/merge/alternatives";
import {reviewDrafts} from "@/domain/studio/merge/sample";
import type {Picks} from "@/domain/studio/merge/reconcile";

type Models=[Book,Book,Book];
export type Query={books:Models;picks:Picks;scenario?:string;verify?:string;record?:string;search?:Menu}|
  {example:Book;conflict:boolean}|{text:string};
const FILE="fabric1.merge.v1";
export const MAX_REVIEW_BYTES=768*1024;
const record=z.strictObject({
  format:z.literal(FILE),books:z.tuple([z.unknown(),z.unknown(),z.unknown()]),
  study:z.strictObject({menu:searchSchema,reference:z.string().regex(/^fw_[a-f0-9]{64}$/)}).optional(),
  ...resolutionFields,expected:resolutionFields.expected.optional(),seal:z.string().regex(/^[a-f0-9]{64}$/)
});
type FileData={format:typeof FILE;books:Models;picks:Picks;stamp:string;expected?:string;scenario?:string;study?:{menu:Menu;reference:string};seal:string};
export type Sheet=Omit<Review,"candidate">&{candidate?:Book;file:FileData;study?:Study};
export type Answer=Sheet|{issue:string};

function read(source:unknown){
  checkTransfer(source);
  const a=assemble(source);
  checkTransfer(a.book);
  return a;
}
async function compare(books:unknown[],picks:Picks,scenario?:string,search?:Menu):Promise<Sheet>{
  if(!resolutionFields.picks.safeParse(picks).success)fail("Review up to 256 resolution choices.");
  const [base,left,right]=books.map(read);
  const current=await scan([base,left,right],picks,scenario);
  const {candidate,...review}=current;
  if(candidate)checkTransfer(candidate.book);
  const study=search?await explore([base,left,right],current,search):undefined;
  const data={...(study?{study:{menu:study.menu,reference:study.reference}}:{}),format:FILE as typeof FILE,books:[base.book,left.book,right.book] as Models,
    stamp:review.stamp,picks,...(review.outcome?{expected:review.outcome.expected}:{}),...(scenario?{scenario}:{})};
  const seal=await sha256Hex(canonicalJson(data));
  if(new TextEncoder().encode(JSON.stringify({...data,seal})).length>MAX_REVIEW_BYTES)
    fail("Export the review on a smaller model. The complete review exceeds 768 KiB.");
  return {...review,candidate:candidate?.book,file:{...data,seal},study};
}

export async function execute(q:Query):Promise<Sheet>{
  if("text" in q){
    if(new TextEncoder().encode(q.text).length>MAX_REVIEW_BYTES)fail("Use a review up to 768 KiB.");
    const result=record.safeParse(JSON.parse(q.text));
    if(!result.success)fail("Use a Fabric1 merge review.");
    const {books,picks,stamp,expected,scenario,seal}=result.data;
    const next=await compare(books,picks,scenario,result.data.study?.menu);
    if(next.file.study?.reference!==result.data.study?.reference||next.file.seal!==seal||next.file.stamp!==stamp||next.file.expected!==expected)
      fail("The review file or calculated evidence changed. Check each source again.");
    return next;
  }
  if("example" in q){
    const a=read(q.example);
    const {left,right}=reviewDrafts(a,q.conflict);
    return compare([a.book,left.book,right.book],{});
  }
  return compare(q.books,q.picks,q.scenario,q.search);
}

export async function receive({data}:{data:{query:Query}}){
  let result:Answer;
  try{result=await execute(data.query);}
  catch(error){result={issue:error instanceof Error?error.message:"Unable to compare the versions."};}
  self.postMessage(result);
}
