import {z} from "zod";
import type {Assembly} from "../assemble";
import {buildCompiler} from "../architecture/model";
import {address,fail,identifier} from "../format";
import {decimal} from "../invariance/fraction";
import {family,type Coordinate} from "../stability/model";
import {confirm} from "../stability/trace";
import {compare,validate,type Pair,type Problem} from "./span";
import {checkLinks} from "./proof";

// An explicit pair can compare different internal addresses after a swap.
// Always use physical stocks. Reader aliases must be resolved by the caller.
const channel=z.union([address,z.tuple([address,address])]);
export const request=z.strictObject({
  settings:z.record(address,z.number()).refine(x=>Object.keys(x).length<=48,"Use at most 48 changes.").default({}),
  install:z.record(address,identifier).refine(x=>Object.keys(x).length<=32,"Use at most 32 replacements.").default({}),
  switching:z.boolean().optional(),
  sources:z.array(channel).min(1).max(8),
  readings:z.array(channel).min(1).max(16)
});
export type Request=z.input<typeof request>;
export type Plan=z.output<typeof request>&{switching:boolean};

export function replacement(a:Assembly,install:Plan["install"]){
  if(!Object.keys(install).length)return a;
  const library=a.book.family??fail("Choose replacements from this system’s architecture library.");
  for(const [path,id] of Object.entries(install))
    if(!library.slots.some(slot=>slot.path===path&&slot.options.includes(id)))
      fail("Choose a registered replacement at "+path+".");
  return buildCompiler(a)(library.slots.map(s=>s.options.indexOf(install[s.path])+1));
}

function channels(inputs:Plan["sources"],left:Coordinate[],right:Coordinate[]):Pair[]{
  const seen=new Set<string>();
  return inputs.map(c=>{
    const [l,r]=typeof c==="string"?[c,c]:c;
    if(seen.has(l+"|"+r))fail("Choose each pair of stock addresses once per list.");
    seen.add(l+"|"+r);
    const i=left.findIndex(s=>s.path===l&&!s.lag),j=right.findIndex(s=>s.path===r&&!s.lag);
    if(i<0||j<0)fail("Choose physical stocks in both designs. Check "+(i<0?l:r)+".");
    if(!left[i].unit||left[i].unit!==right[j].unit)
      fail("Use the same declared stock unit for "+l+" and "+r+".");
    return {left:i,right:j};
  });
}

function resolve(a:Assembly,settings:Plan["settings"],first?:Coordinate[]){
  const f=family(a,settings);
  if(first&&(f.coordinates.length!==first.length||f.coordinates.some((q,j)=>q.path!==first[j].path)))
    fail("The state order changed between regimes.");
  const {coordinates}=f;
  const rate=f.at(f.value);
  if(coordinates.length>63)fail("Compare at most 64 states across both designs.");
  const residual=confirm(a,{coordinates,plan:{settings},...rate});
  return {coordinates,matrix:rate.matrix,residual};
}

export function compileResponse(a:Assembly,input:Request){
  const parsed=request.safeParse(input);
  if(!parsed.success)fail("Choose the stock inputs, readings and candidate. "+parsed.error.issues[0].message);
  const plan:Plan={...parsed.data,switching:parsed.data.switching??!!a.book.switching};
  const other=replacement(a,plan.install);
  const regimes=plan.switching?(a.book.switching?.modes??fail("Define regimes and allowed handoffs first.")):
    [{id:"fixed",name:"Fixed",hold:0,next:[] as string[],settings:{}}];
  const changed=Object.keys(plan.settings);
  for(const key of changed){
    if(regimes.some(m=>Object.hasOwn(m.settings,key)))
      fail("A regime controls "+key+". Edit an independent setting.");
  }
  const left:Coordinate[]=[],right:Coordinate[]=[];
  const modes=regimes.map(m=>{
    const l=resolve(a,m.settings,left.length?left:undefined);
    const r=resolve(other,{...m.settings,...plan.settings},right.length?right:undefined);
    if(!left.length){
      left.push(...l.coordinates);
      right.push(...r.coordinates);
      if(left.length+right.length>64)fail("Compare at most 64 states across both designs.");
    }
    return {
      id:m.id,name:m.name,minimum:decimal(m.hold),
      next:m.next.map(t=>regimes.findIndex(v=>v.id===t)),left:l.matrix,right:r.matrix,
      residual:Math.max(l.residual,r.residual)
    };
  });
  const problem:Problem={modes,sources:channels(plan.sources,left,right),readings:channels(plan.readings,left,right)};
  validate(problem);
  return {problem,plan,unit:a.book.time.unit,left,right,modes};
}
export type Model=ReturnType<typeof compileResponse>;
export function analyze(a:Assembly,input:Request){
  const m=compileResponse(a,input);
  const run=compare(m.problem);
  const verified=checkLinks(m.problem,run.sheets.map(s=>s.links));
  return {...m,sheets:verified.sheets,work:{search:run.work,check:verified.work}};
}
export type Analysis=ReturnType<typeof analyze>;
