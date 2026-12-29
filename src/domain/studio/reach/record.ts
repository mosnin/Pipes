import {z} from "zod";
import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {checkTransfer} from "../../cloud/shared-text";
import {assemble,type Assembly} from "../assemble";
import {sameContent} from "../composition";
import {releaseId} from "../release";
import {fail} from "../format";
import type {Q} from "../invariance/fraction";
import {solve,request} from "./solve";
import {explore,search,tryChange,work} from "./search";

export const format="fabric1.load-history.v1";
export const maxBytes=3*1024*1024;
export const hash=z.string().regex(/^fl_[0-9a-f]{64}$/);
export const input=z.strictObject({grid:request.optional(),search:search.optional()});
export type Input=z.output<typeof input>;
type Print<T>=T extends Q?string:T extends object?{[K in keyof T]:Print<T[K]>}:T;
export async function certify(a:Assembly,raw:Input={}){
  const parsed=input.safeParse(raw);
  if(!parsed.success)fail("Check the response grid and search budget.");
  const q=parsed.data;
  const s=solve(a,q.grid);
  const run=q.search?explore(a,s,q.search):undefined;
  const result={format,source:await releaseId(a.book),...s,budget:work(s),
    ...(q.search&&run?{search:q.search,run}:{})};
  const report=JSON.parse(JSON.stringify(result)) as Print<typeof result>;
  const text=canonicalJson(report);
  if(new TextEncoder().encode(text).length>2*1024*1024)fail("Keep the load history under 2 MiB. Choose fewer cells.");
  return {...report,format,expected:"fl_"+await sha256Hex(text)};
}
export type Proof=Awaited<ReturnType<typeof certify>>;
export const select=z.strictObject({base:z.string().regex(/^fs_[0-9a-f]{64}$/),grid:request,search,expected:hash});
export type Selection=z.output<typeof select>;

export async function preview(a:Assembly,choice:Selection){
  if(choice.base!==await releaseId(a.book))fail("The source system changed. Check the current system first.");
  const detail=await certify(a,{grid:choice.grid,search:choice.search});
  if(detail.expected!==choice.expected)fail("The search evidence changed. Inspect this version again.");
  const row=detail.run?.pick;
  if(!row||row.value===undefined||!row.peak)fail("This search did not establish a change.");
  const m=tryChange(a,solve(a,detail.grid),row.path,row.value);
  const proof=await certify(m.model,{grid:detail.grid});
  if(proof.status!=="within"||!sameContent(row.peak,proof.states.map(x=>x.peak))||proof.source===detail.source)
    fail("The candidate did not reproduce the forecast.");
  return {proof,model:m.model,before:detail};
}

const patch=z.strictObject({selection:select,checked:hash});
export async function save(a:Assembly,value:unknown){
  const v=patch.safeParse(value);
  if(!v.success)fail("Use the selected search and reviewed candidate ID.");
  const result=await preview(a,v.data.selection);
  if(result.proof.expected!==v.data.checked)fail("The checked candidate changed.");
  return result.model;
}
const file=z.strictObject({format:z.literal(format),book:z.unknown(),proof:z.unknown(),input});
export async function reopen(text:string){
  if(new TextEncoder().encode(text).length>maxBytes)fail("Choose a history file up to 3 MiB.");
  const f=file.safeParse(JSON.parse(text));
  if(!f.success)fail("Open an exported load history file.");
  checkTransfer(f.data.book);
  const a=assemble(f.data.book),proof=await certify(a,f.data.input);
  if(!sameContent(f.data.proof,proof))fail("The load history or replay changed.");
  return {model:a,proof};
}
