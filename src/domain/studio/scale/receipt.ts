import {z} from "zod";
import {checkTransfer} from "@/domain/cloud/shared-text";
import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {assemble,type Assembly} from "../assemble";
import {sameContent} from "../composition";
import {fail,MAX_QUANTITY} from "../format";
import {releaseId} from "../release";
import {resolve,install} from "../modes/compile";
import {channels,index,compute as replay} from "../modes/study";
import {capacity} from "../capacity";
import {compute,type Scale,type LocalTables} from "./study";
import {request} from "./plan";
import {explain} from "./drivers";

export const format="fabric1.scale.v1";
export const hash=z.string().regex(/^fx_[0-9a-f]{64}$/);
export type Report=Scale&{format:string;source:string;expected:string;external_action_authorized:false};

export async function study(a:Assembly,input:unknown={},progress?:(done:number,total:number)=>void,tables?:LocalTables):Promise<Report>{
  const {engine,...out}=compute(a,input,progress,tables);
  const record={format,source:await releaseId(a.book),...out,external_action_authorized:false as const};
  const text=canonicalJson(record);
  if(new TextEncoder().encode(text).length>2*1024*1024)fail("Narrow the readings to reduce report size.");
  return {...record,engine,expected:"fx_"+await sha256Hex(text)};
}

export function pack(a:Assembly,r:Report){
  checkTransfer(a.book);
  // Engine availability is local. Keep the portable numerical result in the
  // replay file, and report the checking engine on each receiving machine.
  const {engine,...report}=r;
  void engine;
  const text=JSON.stringify({book:a.book,report,format});
  if(new TextEncoder().encode(text).length>3*1024*1024)fail("Keep the export under 3 MiB.");
  return text;
}

export async function reopen(text:string,progress?:(done:number,total:number)=>void){
  if(new TextEncoder().encode(text).length>3*1024*1024)fail("Select a file up to 3 MiB.");
  const input=z.strictObject({book:z.unknown(),report:z.record(z.string(),z.unknown()),format:z.literal(format)}).safeParse(JSON.parse(text));
  if(!input.success)fail("Open a joint capacity study.");
  const {book,report}=input.data;
  checkTransfer(book);
  const a=assemble(book);
  const spec=request.safeParse(report.request);
  if(!spec.success)fail("The capacity request changed.");
  const checked=await study(a,spec.data,progress);
  const {engine,...record}=checked;
  void engine;
  if(!sameContent(record,report))fail("The counts or inputs do not match the replay.");
  return {book:a.book,report:checked};
}

/** The fast count concerns the separated models. Confirm an individual
 * witness on the unsplit system before presenting a whole-model diagnosis. */
export async function witness(a:Assembly,report:Report,id:string){
  if(!index.safeParse(id).success||BigInt(id)>=BigInt(report.quote.total))fail("Choose a combination in this system.");
  if(await releaseId(a.book)!==report.source)fail("Confirm the same system revision.");
  const caps=report.changed?Object.fromEntries(report.pools.map(r=>[r.id,r.proposed])):undefined;
  const shadow=caps&&a.book.pools?assemble({...a.book,pools:a.book.pools.map(p=>({...p,limit:caps[p.id]??p.limit}))}):a;
  const result=replay(shadow,{start:id,limit:1});
  const row=result.rows[0];
  if(!row.normal||!row.fine)fail(row.issue??"Whole-system replay did not finish.");
  const inputs=channels(result);
  for(const {path,index:k,tolerance:d,i} of inputs){
    const x=report.request.observed?.[path];
    const u=result.list[i].spec.cases[row.cases[i]].values[k];
    if(x!==undefined&&(x<u-d||x>u+d))fail("This combination is outside the selected readings.");
  }
  const conditions=report.request.drivers?explain(result.list,row.cases,report.request.drivers):undefined;
  const {system,settings}=install(shadow,resolve(shadow),row.cases);
  const pools=capacity(system,settings).map(({id,limit,peak,margin,fits})=>({id,limit,peak,margin,fits}));
  const first=report.root;
  const local=[row.normal,row.fine].some(t=>t.misses||t.warnings||t.negative);
  const flag=local?"local":row.status==="unchecked"?"unknown":row.status==="pass"?"fit":"held";
  for(const name of ["fit","held","local"] as const)if(first[name].first===id&&name!==flag)
    fail("The enclosing replay and the separated check disagree. Review the model.");
  const bucket=report.buckets.find(v=>v.first===id);
  if(bucket&&(bucket.values.some((x,j)=>x!==pools[j].peak)||bucket.fits!==(flag==="fit")))
    fail("The enclosing pool values differ from the projection.");
  const installed=result.list.map(({path,spec},i)=>({path,load:row.cases[i],rank:spec.cases[row.cases[i]].rank,
    misses:row.localFailures[i]}));
  return {id,flag,pools,installed,...(conditions?{conditions}:{}),issue:row.issue,checks:row.checks,flags:row.misses,
    limits_changed:report.changed,external_action_authorized:false};
}

export function repriced(a:Assembly,report:Report){
  if(report.coupling||report.request.drivers)fail("Repeat without shared conditions before revising capacity.");
  if(report.quote.observed)fail("Repeat the study with all loads before revising capacity.");
  if(!report.changed||!a.book.pools)fail("Change a capacity to create a proposal.");
  const pools=a.book.pools.map(p=>{
    const limit=report.pools.find(v=>v.id===p.id)?.proposed??p.limit;
    if(!Number.isSafeInteger(limit)||limit<0||limit>MAX_QUANTITY)fail("Enter a whole capacity within the supported range.");
    return {...p,limit};
  });
  return assemble({...a.book,pools}).book;
}
