import type {AssignmentBook} from "../../../../integrations/fabric1/assignment.mjs";
import type {Impact,Mode} from "./impact";

const setKey=(names:string[])=>names.join(" ");
const sorted=(a:string[])=>Array.from(new Set(a)).sort();
const covers=(s:Set<string>,all:string[])=>all.every(n=>s.has(n));
export type Objective={limit:number;mode:Mode;includeChanges:boolean;required:string[]};
export const searchLimit=18000;
export type Bundle={definitions:string[];adds:string[];bytes:number;changes:number};

function prefer(x:Bundle,y:Bundle){
  return y.adds.length-x.adds.length||x.changes-y.changes||x.definitions.length-y.definitions.length||
    x.bytes-y.bytes||(setKey(x.definitions)<setKey(y.definitions)?-1:setKey(y.definitions)<setKey(x.definitions)?1:0);
}

// A pinned skill requires all of its missing or changed declarations. No
// inferred grant, publication order or probability enters the objective.
export function portfolio(impact:Impact,book:AssignmentBook,query:Objective,cap=searchLimit){
  const {mode,limit,includeChanges,required}=query;
  if(!["task","read"].includes(mode)||typeof includeChanges!=="boolean"||!Array.isArray(required)||
    !Number.isSafeInteger(limit)||limit<0||limit>12||!Number.isSafeInteger(cap)||cap<1||cap>searchLimit||
    required.length>8||new Set(required).size!==required.length||required.some(k=>typeof k!=="string"||!Object.hasOwn(book.skills,k)))
    throw Error("Choose up to eight distinct skills and a limit of zero to twelve definitions.");
  const skill=mode==="read"?impact.read:impact.work;
  const changes=(id:string)=>book.tools[id].effect!=="read";
  const jobs=skill.map(s=>({skill:s.name,needs:sorted([...s.missing,...s.changed]),listed:!!s.required.length}));
  const pinned=jobs.filter(j=>required.includes(j.skill));
  const needed=sorted(pinned.flatMap(p=>p.needs));
  const blocked=impact.routeMismatch?"Compare a matching product and MCP endpoint first.":
    pinned.some(p=>!p.listed)?"A selected skill has no tools in this mode.":
    !includeChanges&&needed.some(changes)?"A selected skill requires a tool that can change data or call an external service.":
    needed.length>limit?"The selected skills require at least "+needed.length+" definitions.":undefined;
  const baseline=jobs.filter(j=>j.listed&&!j.needs.length).length;
  if(blocked)return {blocked,needed,baseline};
  const eligible=jobs.filter(j=>j.listed&&j.needs.length&&j.needs.length<=limit&&
    (includeChanges||!j.needs.some(changes))&&sorted([...j.needs,...needed]).length<=limit);
  // Process shared tools early. At each depth we only remember which
  // unfinished skills can still succeed. Skipping a tool removes every
  // dependent skill. Taking its last missing tool earns a skill exactly once.
  const base=new Set(needed);
  const open=eligible.map(j=>j.needs.filter(t=>!base.has(t))).filter(v=>v.length);
  const alphabet=sorted(open.flat());
  const id=new Map(alphabet.map((k,i)=>[k,1n<<BigInt(alphabet.length-1-i)]));
  const ranks=alphabet.map(name=>({name,count:open.filter(v=>v.includes(name)).length}))
    .sort((a,b)=>b.count-a.count);
  const touches=ranks.map(()=>0n),ends=ranks.map(()=>0n);
  let live=0n;
  for(let j=0;j<open.length;j++){
    const flag=1n<<BigInt(j);
    let last=0;
    for(const key of open[j]){
      const i=ranks.findIndex(v=>v.name===key);
      touches[i]|=flag;last=Math.max(i,last);
    }
    ends[last]|=flag;
    live|=flag;
  }
  type Point={benefit:number;changes:number;bytes:number;names:bigint};
  type Table=(Point|undefined)[];
  const zero:Table=[{benefit:0,changes:0,bytes:0,names:0n}];
  const memory=ranks.map(()=>new Map<bigint,Table>());
  let exact=true,states=0,work=0;
  const width=limit-base.size;
  const visit=(start:number,alive:bigint):Table=>{
    if(alive===0n||!width)return zero;
    let i=start;
    while(i<ranks.length&&!(touches[i]&alive))i++;
    if(i>=ranks.length)return zero;
    const prior=memory[i].get(alive);
    if(prior)return prior;
    if(states>=cap){exact=false;return zero;}
    states++;
    const take=visit(i+1,alive&~ends[i]);
    const skip=visit(i+1,alive&~touches[i]);
    const table=skip.slice();
    let gain=0;
    for(let done=alive&ends[i];done;done&=done-1n)gain++;
    const name=ranks[i].name;
    for(let size=1;size<=width&&size<=take.length;size++){
      const point=take[size-1];
      if(!point)continue;
      work++;
      const next={benefit:point.benefit+gain,changes:point.changes+Number(changes(name)),
        bytes:point.bytes+book.tools[name].bytes,names:point.names|id.get(name)!};
      const other=table[size];
      if(!other||next.benefit>other.benefit||next.benefit===other.benefit&&
         (next.changes<other.changes||next.changes===other.changes&&
           (next.bytes<other.bytes||next.bytes===other.bytes&&next.names>other.names)))table[size]=next;
    }
    memory[i].set(alive,table);
    return table;
  };
  const table=visit(0,live);
  const bestAt:Array<Bundle|undefined>=Array(limit+1).fill(undefined);
  for(let k=0;k<table.length;k++){
    const point=table[k];
    if(!point)continue;
    const definitions=sorted([...needed,...alphabet.filter(t=>!!(point.names&id.get(t)!))]);
    const pool=new Set(definitions);
    const adds=eligible.filter(j=>covers(pool,j.needs)).map(j=>j.skill).sort();
    const bytes=definitions.reduce((n,t)=>n+book.tools[t].bytes,0)+Math.max(0,pool.size-1)+(pool.size?2:0);
    const plan={definitions,adds,bytes,changes:definitions.filter(changes).length};
    for(let i=definitions.length;i<=limit;i++){
      const prior=bestAt[i];
      if(!prior||prefer(plan,prior)<0)bestAt[i]=plan;
    }
  }
  const best=bestAt[limit]!;
  // Each newly complete job gives one unit of credit, split equally
  // among its missing definitions. Upward rounding preserves the bound.
  const credit=new Map<string,number>();
  let secured=0;
  for(const job of eligible){
    const left=job.needs.filter(k=>!base.has(k));
    if(!left.length){secured++;continue;}
    for(const k of left)credit.set(k,(credit.get(k)??0)+Math.ceil(1e6/left.length));
  }
  const optimistic=secured+Math.floor([...credit.values()].sort((a,b)=>b-a).slice(0,limit-base.size).reduce((a,b)=>a+b,0)/1e6);
  const upper=exact?best.adds.length:Math.min(eligible.length,optimistic);
  return {best,exact,needed,baseline,upper,states,work,bestAt};
}
