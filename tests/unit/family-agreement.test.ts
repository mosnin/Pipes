// @vitest-environment node
import {expect,it} from "vitest";
import {agreementStudy,compactAgreement,heldOut,labelId,normalizeFamily} from "@/domain/cloud/agreement";
import {assignment,benchmarkResult,pairedTail,validateBenchmark,type Benchmark,type Observation} from "@/domain/cloud/benchmark";

function suite(size=24):Benchmark{
  const {cases,...design}=validateBenchmark({name:"Private test",grader:"label",repetitions:2,
    version:"bp_"+"f".repeat(32),baseline:"bp_"+"b".repeat(32),output:"pick",baselineOutput:"pick",
    agreement:{reference:"reviewed",minimum:40},
    cases:Array.from({length:size},(_,i)=>({input:"Prompt "+i,family:"Private ticket "+i,expected:i%2?"Wrong item":"Rédelivery"}))});
  return {rev:0,cases,info:{...design,id:"paired",source:"user",method:"answer.v1",
    maxCostMicros:20000,createdAt:123,cases:size,trials:size*4}};
}
function decisions(s:Benchmark,adjust?:(o:Observation,index:number,repeat:number,base:boolean)=>void){
  return Array.from({length:s.info.trials},(_,slot)=>{
    const {index,repetition,baseline}=assignment(s.info,slot);
    const o:Observation={slot,project:"project"+slot,closed:true,state:"completed",
      costMicros:baseline?120:95,reserved:0,elapsedMs:5000+slot,
      pass:!baseline,labelId:baseline?-1:index%2};
    adjust?.(o,index,repetition,baseline);
    return o;
  });
}
function compare(s:Benchmark,observations=decisions(s)){
  return benchmarkResult(s.info,observations,undefined,s).agreement!;
}

it("normalizes family IDs without letting equivalent inputs cross splits",()=>{
  expect(normalizeFamily("  RESOLVE    ３ ")).toBe("resolve 3");
  expect(heldOut("Ticket ０２")).toBe(heldOut("ticket 02 "));
  const s=suite();
  const common={name:"a",version:s.info.version,baseline:s.info.baseline,output:"pick",baselineOutput:"pick",
    repetitions:1,agreement:s.info.agreement,grader:"label"};
  const a={family:"red",input:'{"b":2,"a":4}',expected:"a"};
  const b={family:"blue",input:'{ "a":4, "b":2 }',expected:"b"};
  expect(()=>validateBenchmark({...common,cases:[a,b]})).toThrow(/equivalent/i);
  expect(()=>validateBenchmark({...common,cases:[a,{...b,input:"x",family:"RED"}]})).toThrow(/two independent/i);
  expect(()=>validateBenchmark({...common,cases:[a,{...b,family:undefined}]})).toThrow(/private family/i);
  expect(()=>validateBenchmark({...common,agreement:undefined,cases:[a,b]})).toThrow(/enable/i);
  expect(()=>validateBenchmark({...common,baseline:undefined,baselineOutput:undefined,cases:[a,b]})).toThrow(/two versions/i);
  expect(()=>validateBenchmark({...common,cases:[a,{...b,input:"x",family:"bad\u200btag"}]})).toThrow();
});

it("reports grouped gains, spending and agreement without leaking private data",()=>{
  const s=suite();
  const p=compare(s);
  expect(p.reason).toBe("ready");
  expect(p.all.candidate).toMatchObject({families:24,reliable:24,cases:24,reliableCases:24,
    costMicros:4560,observations:48,correct:48,failures:0,unstable:0,
    categories:{classes:2,balanced:1,kappa:1,outside:0}});
  expect(p.all.baseline.categories).toEqual({classes:2,balanced:0,kappa:0,outside:48});
  expect(p.all.families).toMatchObject({gains:24,losses:0,both:0,neither:0});
  expect(p.all.families.p).toBeCloseTo(2**-23,12);
  expect(p.holdout!.candidate.families+p.development!.candidate.families).toBe(24);
  expect(p.holdout!.families.p).toBe(2**(1-p.holdout!.candidate.families));
  expect(p.all.costChangeMicros).toBe(-1200);
  expect(JSON.stringify(p)).not.toMatch(/private|Rédelivery|item|Prompt|project\d|labelId/i);
  expect(labelId(s," re\u0301delivery ")).toBe(0);
  expect(labelId(s,"Other sensitive label")).toBe(-1);
  expect(JSON.stringify(compactAgreement(p)).length).toBeLessThan(400);
  expect(compare(s,decisions(s).reverse())).toEqual(p);
});

it("does not gain extra family evidence by multiplying variants or repetitions",()=>{
  const s=suite();
  s.cases.forEach((c,i)=>{c.family="Family "+(i<16?0:i-15);});
  const records=decisions(s,(o,index,repeat,base)=>{
    if(!base&&index===0&&repeat===1){o.pass=false;o.labelId=1;}
  });
  const p=compare(s,records);
  expect(p.all.candidate).toMatchObject({families:9,reliable:8,cases:24,reliableCases:23,
    correct:47,unstable:1});
  expect(p.all.candidate.meanFamilyAccuracy).toBeCloseTo((8+31/32)/9,11);
  expect(p.all.candidate.categories?.kappa).toBeCloseTo(23/24,11);
  expect(p.all.families.gains).toBe(8);
  expect(p.all.cases.gains).toBe(23);
  expect(p.all.sensitivity?.low).toBeCloseTo(22/23,10);
  expect(p.all.sensitivity?.high).toBe(1);
  expect(p.all.sensitivity?.se).toBeCloseTo(Math.sqrt(1/9+8/576)/24,11);
  expect(p.all.sensitivity?.naiveSe).toBeCloseTo(1/24,11);
  expect(p.all.families.p).toBe(1/128);
  expect(p.all.candidate.interval.upper).toBeLessThan(1);
  const original=s.cases.map(x=>heldOut(x.family!));
  s.cases.sort((a,b)=>b.input.localeCompare(a.input));
  expect(s.cases.map(x=>heldOut(x.family!)).sort()).toEqual(original.sort());
});
it("charges canceled projects as misses and holds any regression, including a hidden sibling",()=>{
  const s=suite();
  s.cases[1].family=s.cases[0].family;
  const loss=decisions(s,(o,i,_,base)=>{
    if(!i){o.pass=base;o.labelId=base?0:1;}
  });
  const a=compare(s,loss);
  expect(a.reason).toBe("regression");
  expect(a.all.cases.losses).toBe(1);
  expect(a.all.families.losses).toBe(0);
  const miss=decisions(s,(o,i,rep,base)=>{
    if(i===5&&rep===1&&!base){o.state="canceled";o.pass=false;delete o.labelId;}
  });
  const p=compare(s,miss);
  expect(p.reason).toBe("failures");
  expect(p.all.candidate).toMatchObject({correct:47,observations:48,failures:1,unstable:1});
  expect(p.all.candidate.categories?.outside).toBe(0);
  expect(p.all.candidate.categories?.balanced).toBeCloseTo(47/48);
});
it("withholds early or invalid results and detects a detached private reference",()=>{
  const s=suite(),rows=decisions(s);
  expect(compare(s,rows.slice(1))).toBeUndefined();
  expect(compare(s,[...rows,rows[0]])).toBeUndefined();
  expect(()=>compare(s,rows.map((o,i)=>i===0?{...o,labelId:1}:o))).toThrow(/private reference/);
  expect(()=>compare(s,rows.map((o,i)=>i===0?{...o,project:rows[1].project}:o))).toThrow(/one closed/);
  expect(()=>compare(s,rows.map((o,i)=>i===0?{...o,state:"failed"}:o))).toThrow(/unsuccessful/);
  expect(()=>agreementStudy(s.info,s,rows.slice(1).map(r=>assignment(s.info,r.slot)),
    new Map(rows.map(x=>[x.slot,x])),pairedTail)).toThrow(/matching repetitions/);
  expect(()=>compare({...s,cases:s.cases.slice(1)},rows)).toThrow(/private family/);
});
it("never upgrades a small, overlapping, insufficient or uninformative test",()=>{
  const s=suite(),r=decisions(s);
  for(const c of s.cases)c.family="same";
  expect(compare(s,r).reason).toBe("no_split");
  const t=suite();
  t.info.agreement!.minimum=100;
  expect(compare(t).reason).toBe("floor");
  t.retest={source:"earlier",repeated:0,duplicates:0,sharedFamilies:1};
  expect(compare(t).reason).toBe("overlap");
  const b=suite();
  const same=decisions(b,(o,i)=>{o.pass=true;o.labelId=i%2;});
  expect(compare(b,same).reason).toBe("weak");
  const x=suite(4);
  x.cases[0].family="Aa";
  x.cases[1].family=Array.from({length:200},(_,i)=>"b"+i).find(k=>heldOut(k)!==heldOut("Aa"))!;
  expect(compare(x).reason).toBe("small");
});
it("keeps agreement defined on routes, noncategories and constant references",()=>{
  const s=suite();
  s.info.grader="route";
  const rows=decisions(s,(o,i,_,base)=>{
    delete o.labelId;
    o.route=s.cases[base?1-i%2:i%2].expected;
  });
  expect(compare(s,rows).all.baseline.categories!.kappa).toBe(-1);
  s.info.grader="text";
  expect(compare(s,rows).all.candidate.categories).toBeUndefined();
  s.info.grader="label";
  s.cases.forEach(c=>{c.expected="yes";});
  expect(compare(s,decisions(s,o=>{o.pass=true;o.labelId=0;})).all.candidate.categories!.kappa).toBeNull();
});

it("never calls a retest improved on raw case gains when the family evidence is insufficient",()=>{
  const s=suite(12);
  const retest={source:"original",duplicates:0,repeated:0};
  s.cases.forEach((c,i)=>{c.family=i<11?"related":"new";});
  const paired=benchmarkResult(s.info,decisions(s),retest,{...s,retest});
  expect(paired.comparison!.p).toBeLessThan(.05);
  expect(paired.agreement?.review).toBe(false);
  expect(paired.review?.signal).toBe("inconclusive");
  const independent=suite();
  const strong=benchmarkResult(independent.info,decisions(independent),retest,{...independent,retest});
  expect(strong.review?.signal).toBe("improved");
  const overlap={...retest,sharedFamilies:1};
  const repeated=benchmarkResult(independent.info,decisions(independent),overlap,{...independent,retest:overlap});
  expect(repeated.agreement?.reason).toBe("overlap");
  expect(repeated.review?.signal).toBe("overlap");
});
