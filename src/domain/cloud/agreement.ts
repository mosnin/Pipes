import {z} from "zod";
import {pairedDifference,wilson} from "@/domain/evals/estimators";
import type {Benchmark, BenchmarkSpec, BenchmarkInfo, Observation} from "./benchmark";
import {invalid} from "./plan";

export const agreementSchema = z.strictObject({
  reference:z.enum(["registered","reviewed"]),
  minimum:z.number().int().min(0).max(100)
}).describe("Compare two versions by case family. Minimum is a percentage of fully reliable families. Reviewed declares independently reviewed answers.");
export const familySchema=z.string().trim().min(1).max(80).refine(x=>!/[\p{Cc}\p{Cf}]/u.test(x))
  .describe("Private stable family key. Group variants of the same incident. Never include a person or secret.");

export function normalizeFamily(key:string){
  return key.normalize("NFKC").trim().toLowerCase().replace(/\s+/gu," ");
}

// A fixed bucket on family only. It is a sampling convention, never an
// identifier or a privacy mechanism. Adding rows cannot move old families.
// Use the same integer mixing as dynamics.hashDraw, without importing the
// continuous simulator into the project runner or allocating a large array.
export function heldOut(family:string){
  let h=0x811c9dc5;
  for(const v of "fabric1.review.v1/"+normalizeFamily(family)){
    h=Math.imul(h^v.codePointAt(0)!,0x01000193);
    h ^= h>>>15;
    h=Math.imul(h,0x2c1b3c6d);
    h ^= h>>>12;
  }
  return h<0;
}

export function validateFamilies(spec:BenchmarkSpec,keys:string[]){
  const {agreement,cases}=spec;
  if(!agreement){
    if(cases.some(c=>c.family!==undefined))invalid("Enable family comparison before including family keys.");
    return;
  }
  if(!spec.baseline||spec.thresholds||spec.cutoffs)
    invalid("Compare two versions without a rule or cutoff search.");
  const byInput=new Map<string,string>();
  for(const [i,c] of cases.entries()){
    if(!c.family||!normalizeFamily(c.family))invalid("Give each case a private family key.");
    const key=keys[i], family=normalizeFamily(c.family);
    if(byInput.has(key)&&byInput.get(key)!==family)
      invalid("Equivalent inputs must share a family, even when case, spacing or JSON order differs.");
    byInput.set(key,family);
  }
  if(new Set(byInput.values()).size<2)invalid("Use at least two independent families.");
}

type Slot={index:number;slot:number;baseline:boolean};
type Item={index:number;fold:boolean;family:number;expected:number};
type Answers={by:Item[];budget:number;labels:boolean};
export function labelId(suite:Benchmark,raw:string){
  if(!suite.info.agreement||suite.info.grader!=="label")return;
  const key=raw.trim().normalize("NFC").toLowerCase();
  // Only retain a private ordinal. Never persist the free-form prediction
  // in a test observation. Unknown labels share the non-reference class.
  return suite.cases.findIndex(c=>c.expected.trim().normalize("NFC").toLowerCase()===key);
}

function bundle(info:BenchmarkInfo,suite:Benchmark):Answers{
  if(info.id!==suite.info.id||suite.cases.length!==info.cases||!info.baseline)
    invalid("The private family register does not match this test.");
  const labels=info.grader==="route"||info.grader==="label";
  const ids=new Map<string,number>();
  const by=suite.cases.map(({expected,family},index)=>{
    if(!family)invalid("A family key is missing from the private register.");
    const key=normalizeFamily(family);
    if(!ids.has(key))ids.set(key,ids.size);
    const item=info.grader==="label"?labelId(suite,expected)!:suite.cases.findIndex(c=>c.expected===expected);
    return {index,family:ids.get(key)!,fold:heldOut(key),expected:item};
  });
  return {by,budget:info.agreement!.minimum/100,labels};
}

type Row={index:number;expected:number;answer:number;correct:boolean;failed:boolean;cost:number;elapsed:number};
type Scores={families:number;cases:number;observations:number;correct:number;accuracy:number;
  reliableCases:number;reliable:number;interval:ReturnType<typeof wilson>;failures:number;
  unstable:number;costMicros:number;p95Ms:number;meanFamilyAccuracy:number;
  categories?:{classes:number;kappa:number|null;balanced:number;outside:number}};

function categorical(rows:Row[]){
  const expected=new Map<number,number>(),chosen=new Map<number,number>(),hits=new Map<number,number>();
  for(const x of rows){
    expected.set(x.expected,(expected.get(x.expected)??0)+1);
    chosen.set(x.answer,(chosen.get(x.answer)??0)+1);
    if(x.correct)hits.set(x.expected,(hits.get(x.expected)??0)+1);
  }
  const n=rows.length;
  let same=0,balanced=0,total=0;
  for(const [key,support] of expected){
    same+=support*(chosen.get(key)??0);
    balanced+=(hits.get(key)??0)/support;
    total+=hits.get(key)??0;
  }
  return {classes:expected.size,kappa:n*n===same?null:(total*n-same)/(n*n-same),
    balanced:balanced/expected.size,outside:chosen.get(-1)??0};
}

function score(rows:Row[],by:Item[],labels:boolean){
  const families=new Map<number,Row[]>();
  const cases=new Map<number,Row[]>();
  for(const v of by){
    const trial=rows.filter(r=>r.index===v.index);
    if(!trial.length)invalid("Missing a registered repetition.");
    cases.set(v.index,trial);
    families.set(v.family,[...(families.get(v.family)??[]),...trial]);
  }
  const perfect=(group:Row[])=>group.every(r=>r.correct);
  const wins=(group:Row[])=>group.filter(r=>r.correct).length;
  const reliable=[...families.values()].filter(perfect).length;
  const elapsed=rows.map(r=>r.elapsed).sort((a,b)=>a-b);
  const report:Scores={
    families:families.size,cases:cases.size,observations:rows.length,correct:wins(rows),accuracy:wins(rows)/rows.length,
    reliableCases:[...cases.values()].filter(perfect).length,reliable,interval:wilson(reliable,families.size),
    failures:rows.filter(x=>x.failed).length,unstable:[...cases.values()].filter(v=>wins(v)!==0&&!perfect(v)).length,
    costMicros:rows.reduce((n,r)=>n+r.cost,0),p95Ms:elapsed[Math.ceil(.95*rows.length)-1],
    meanFamilyAccuracy:[...families.values()].reduce((n,g)=>n+wins(g)/g.length,0)/families.size,
    ...(labels?{categories:categorical(rows)}:{})
  };
  return {report,casePass:new Map([...cases].map(([k,v])=>[k,perfect(v)])),
    familyPass:new Map([...families].map(([k,v])=>[k,perfect(v)]))};
}

type Tail=(gains:number,losses:number)=>number;
function paired(a:Map<number,boolean>,b:Map<number,boolean>){
  let gains=0,losses=0,both=0,neither=0;
  for(const [k,pass]of a){
    const prev=b.get(k);
    if(prev===undefined)invalid("Inconsistent family membership.");
    if(pass){if(prev)both++;else gains++;}
    else if(prev)losses++;
    else neither++;
  }
  return {gains,losses,both,neither,change:(gains-losses)/a.size};
}

// Keep all versions paired at the case level. Summing residuals by
// family makes repeated variants visible in the error estimate. Dropping
// one whole family at a time is a sensitivity check, not a confidence band.
function caseSensitivity(items:Item[],a:Map<number,boolean>,b:Map<number,boolean>){
  const groups=new Map<number,{n:number;sum:number}>();
  const diffs=items.map(({family,index})=>{
    const delta=Number(a.get(index))-Number(b.get(index));
    const g=groups.get(family)??{n:0,sum:0};
    g.n++;
    g.sum+=delta;
    groups.set(family,g);
    return delta;
  });
  if(groups.size<2)return null;
  const {se,naiveSe}=pairedDifference(diffs,{clusters:items.map(i=>String(i.family))});
  const sum=diffs.reduce((n,d)=>n+d,0);
  const remaining=[...groups.values()].map(g=>(sum-g.sum)/(items.length-g.n));
  return {se,naiveSe,low:Math.min(...remaining),high:Math.max(...remaining)};
}

function compare(rows:Row[],base:Row[],by:Item[],labels:boolean,tail:Tail){
  if(!by.length)return null;
  const group=new Set(by.map(r=>r.index));
  const arm=(source:Row[])=>score(source.filter(r=>group.has(r.index)),by,labels);
  const a=arm(rows),b=arm(base);
  const families=paired(a.familyPass,b.familyPass),cases=paired(a.casePass,b.casePass);
  const p=tail(families.gains,families.losses);
  const sensitivity=caseSensitivity(by,a.casePass,b.casePass);
  return {candidate:a.report,baseline:b.report,cases,sensitivity,families:{...families,p},
    costChangeMicros:a.report.costMicros-b.report.costMicros};
}
type Fold=NonNullable<ReturnType<typeof compare>>;
type Reason="overlap"|"no_split"|"failures"|"regression"|"small"|"floor"|"weak"|"ready";
function decision(all:Fold,development:Fold|null,test:Fold|null,floor:number,suite:Benchmark):Reason{
  if(suite.retest&&(suite.retest.repeated||suite.retest.duplicates||suite.retest.sharedFamilies))return "overlap";
  if(!development||!test)return "no_split";
  if(all.candidate.failures||all.baseline.failures)return "failures";
  if(all.cases.losses||all.families.losses)return "regression";
  if(test.candidate.families<6||development.candidate.families<2)return "small";
  if(test.candidate.interval.lower<floor)return "floor";
  if(!test.families.gains||test.families.p>=.05)return "weak";
  return "ready";
}

export function agreementStudy(info:BenchmarkInfo,suite:Benchmark|undefined,trials:Slot[],
  seen:Map<number,Observation>,tail:Tail){
  if(!info.agreement||!suite)return;
  const {by,budget,labels}=bundle(info,suite);
  const baseline:Row[]=[],candidate:Row[]=[];
  const unique=new Set<string>(),slots=new Set<number>();
  for(const t of trials){
    const o=seen.get(t.slot),spec=by[t.index];
    if(!o?.closed||o.pass===undefined||!spec||unique.has(o.project)||slots.has(t.slot)||
       o.slot!==t.slot||!(["completed","failed","canceled"] as string[]).includes(o.state))
      invalid("A family comparison needs one closed observation per registered project.");
    unique.add(o.project);slots.add(t.slot);
    const failed=o.state!=="completed";
    let answer=-2;
    if(!failed&&labels){
      answer=info.grader==="label"?o.labelId??-3:suite.cases.findIndex(c=>c.expected===o.route);
      if(answer < -1||answer>=by.length||!Number.isInteger(answer)||
          (answer>=0&&by[answer].expected!==answer)||(answer===spec.expected)!==o.pass)
        invalid("An answer observation does not match its private reference.");
    }
    if(failed&&o.pass)invalid("An unsuccessful execution cannot count as agreement.");
    (t.baseline?baseline:candidate).push({index:t.index,answer,expected:spec.expected,
      correct:o.pass,failed,cost:o.costMicros,elapsed:o.elapsedMs});
  }
  for(const {index} of by)for(const arm of [baseline,candidate])
    if(arm.filter(r=>r.index===index).length!==info.repetitions)
      invalid("A family comparison needs matching repetitions on both versions.");
  const all=compare(candidate,baseline,by,labels,tail)!;
  const development=compare(candidate,baseline,by.filter(r=>!r.fold),labels,tail);
  const holdout=compare(candidate,baseline,by.filter(r=>r.fold),labels,tail);
  const reason=decision(all,development,holdout,budget,suite);
  return {method:"review.family.v1" as const,reference:info.agreement.reference,
    minimum:info.agreement.minimum,reason,review:reason==="ready",all,development,holdout};
}
export type Agreement=NonNullable<ReturnType<typeof agreementStudy>>;
export type FoldName="all"|"development"|"holdout";

export function compactAgreement(a:Agreement){
  const s=a.holdout;
  return {method:a.method,reason:a.reason,review:a.review,reference:a.reference,minimum:a.minimum,
    families:a.all.candidate.families,holdout:s?{families:s.candidate.families,
      reliable:s.candidate.reliable,baseline:s.baseline.reliable,lower:s.candidate.interval.lower,
      gains:s.families.gains,losses:s.families.losses,p:s.families.p}:null};
}
