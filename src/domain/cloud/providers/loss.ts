import {MAX_PATHS} from "../paths";
import {invalid} from "../plan";

/** Count shared losses exactly. A variable is a workspace toolkit, not a task
 * or an installation. The coefficient of x^k y^s counts k-tool losses with
 * exactly s surviving routes. No independence or probability assumption. */
type Polynomial=Map<number,bigint>;
type Answer={terms:Polynomial;cut:bigint|null};
const width=MAX_PATHS+1;
const bits=(m:bigint)=>{
  const rows:bigint[]=[];
  while(m){const b=m&-m;rows.push(b);m^=b;}
  return rows;
};
const union=(rows:bigint[])=>rows.reduce((a,b)=>a|b,0n);
const add=(p:Polynomial,idx:number,count:bigint)=>p.set(idx,(p.get(idx)??0n)+count);
function shortest(a:bigint|null,b:bigint|null) {
  if(a===null)return b;
  if(b===null)return a;
  const diff=bits(a).length-bits(b).length;
  if(diff)return diff<0?a:b;
  const first=(a^b)&-(a^b);
  return (a&first)?a:b;
}

export type LossRow={
  lost:number; cases:string; all:string; partial:string; none:string;
  min:number; max:number; counts:{survive:number;count:string}[];
};
const LIMIT={states:8192,work:600_000,terms:100_000} as const;
type Budget={[K in keyof typeof LIMIT]:number};
const capped=Symbol("outage calculation limit");

export function outageSpectrum(paths:string[][],limits:Partial<Budget>={}) {
  const tools=[...new Set(paths.flat())].sort();
  if(paths.length>MAX_PATHS||tools.length>128)invalid("Split the connection study into smaller plans.");
  const index=new Map(tools.map((key,i)=>[key,1n<<BigInt(i)]));
  const masks=paths.map(p=>union(p.map(s=>index.get(s)!)));
  const domain=(1n<<BigInt(tools.length)).toString();
  const memo=new Map<string,Answer>();
  const budget={...LIMIT,...limits};
  const stats={states:0,work:0,terms:0};
  function count(n:number){
    if((stats.work+=n)>budget.work)throw capped;
  }
  function product(a:Polynomial,b:Polynomial){
    count(a.size*b.size);
    const out:Polynomial=new Map();
    for(const [x,c] of a)for(const [y,d] of b)add(out,x+y,c*d);
    return out;
  }
  function expand(p:Polynomial,free:bigint){
    if(!free)return p;
    // Variables no longer used by any surviving route remain real outages.
    const n=bits(free).length;
    let c=1n;
    const choices:Polynomial=new Map([[0,c]]);
    for(let k=1;k<=n;k++){
      c=c*BigInt(n-k+1)/BigInt(k);
      choices.set(k*width,c);
    }
    return product(p,choices);
  }
  function solve(remaining:bigint[]):Answer{
    const rows=remaining.filter(m=>m!==0n);
    const fixed=remaining.length-rows.length;
    if(!rows.length)return {terms:new Map([[fixed,1n]]),cut:fixed?null:0n};
    if(fixed){
      const child=solve(rows);
      count(child.terms.size);
      return {terms:new Map([...child.terms].map(([i,c])=>[i+fixed,c])),cut:null};
    }
    const key=rows.join(".");
    const cached=memo.get(key);
    if(cached)return cached;
    if(++stats.states>budget.states)throw capped;
    count(rows.length);
    // Independent groups compose by convolution. Never merge equal rows.
    // Distinct branches can depend on the very same set of providers.
    let group=rows[0],before=0n;
    while(before!==group){
      before=group;
      for(const mask of rows)if(mask&group)group|=mask;
    }
    const all=union(rows);
    let answer:Answer;
    if(all!==group){
      const a=solve(rows.filter(m=>m&group)),b=solve(rows.filter(m=>!(m&group)));
      answer={terms:product(a.terms,b.terms),cut:a.cut===null||b.cut===null?null:a.cut|b.cut};
    }else{
      const freq=new Map<bigint,number>();
      for(const mask of rows)for(const b of bits(mask))freq.set(b,(freq.get(b)??0)+1);
      count(freq.size);
      let bit=0n,hi=0;
      for(const [b,n] of freq)if(n>hi||(n===hi&&b<bit)){hi=n;bit=b;}
      const active=solve(rows.map(m=>m&~bit));
      const left=rows.filter(m=>!(m&bit));
      const down=solve(left);
      const extra=expand(down.terms,all&~(union(left)|bit));
      count(active.terms.size+extra.size);
      const terms=new Map(active.terms);
      for(const [i,c] of extra)add(terms,i+width,c);
      answer={terms,cut:shortest(active.cut,down.cut===null?null:down.cut|bit)};
    }
    if((stats.terms+=answer.terms.size)>budget.terms)throw capped;
    memo.set(key,answer);
    return answer;
  }
  if(!paths.length)return {status:"blocked" as const,domain,tools,stats,cut:[] as string[],rows:[] as LossRow[]};
  try{
    const {terms,cut}=solve(masks);
    const rows:LossRow[]=Array.from({length:tools.length+1},(_,lost)=>{
      let cases=0n;
      const counts=[];
      for(let s=0;s<=paths.length;s++){
        const n=terms.get(lost*width+s)??0n;
        if(n)counts.push({survive:s,count:String(n)});
        cases+=n;
      }
      const none=terms.get(lost*width)??0n;
      const all=terms.get(lost*width+paths.length)??0n;
      return {lost,cases:String(cases),all:String(all),partial:String(cases-none-all),none:String(none),
        min:counts[0].survive,max:counts.at(-1)!.survive,counts};
    });
    return {status:"exact" as const,domain,tools,stats,rows,cut:cut===null?null:tools.filter(t=>cut&index.get(t)!)};
  }catch(e){
    if(e!==capped)throw e;
    return {status:"limited" as const,domain,tools,stats,cut:null,rows:[] as LossRow[]};
  }
}
export type Spectrum=ReturnType<typeof outageSpectrum>;
