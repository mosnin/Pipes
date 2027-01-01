import {fail,join,within} from "../format";
import type {Plan} from "./plan";
import type {Count} from "./fold";
import {minimum,Limit,type Effort,type Rule} from "./minimum";
import type {Tape} from "./tape";

type Item={path:string;owner:string;unit:string;tolerance:number;cost:number;proposed:boolean;values:number[]};

function signals(p:Plan){
  const items:Item[]=[];
  const paths=new Set<string>();
  function add(u:Plan["units"][number],index:number,cost:number,tolerance:number,proposed:boolean){
    const field=u.spec.basis[index];
    if(!field)fail("Use a load input from the installed plan.");
    const path=join(u.path,field.path);
    if(p.request.observed?.[path]!==undefined){
      if(proposed)fail("Clear the existing reading before proposing a probe here.");
      return;
    }
    const name=(proposed?"trial.":"installed.")+path;
    if(paths.has(name))fail("Use each proposed measurement once.");
    paths.add(name);
    const values=u.spec.cases.map(c=>c.values[index]);
    if(!values.every(x=>Number.isFinite(Math.abs(x)+tolerance)))fail("Use a finite reading range.");
    items.push({path,owner:u.path,unit:field.unit,tolerance,cost,proposed,values});
  }
  for(const u of p.units)for(const s of u.spec.signals)add(u,s.index,s.cost,s.tolerance,false);
  for(const v of p.request.panel?.probes??[]){
    const rows=p.units.filter(u=>u.definition===v.definition&&(!v.under||within(u.path,v.under)));
    if(rows.length!==v.count)fail("Check the number of installed copies for the trial probe.");
    for(const u of rows)add(u,u.spec.basis.findIndex(b=>b.path===v.path),v.cost,v.tolerance,true);
  }
  if(items.length>512)fail("Keep this study to 512 measurements or fewer.");
  return items.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:Number(a.proposed)-Number(b.proposed));
}

function expand(id:bigint,p:Plan){
  if(id<0n||id>=p.root.total)fail("Choose a combination inside the study.");
  const result=new Map<string,number>();
  for(let i=p.units.length-1;i>=0;i--){
    const u=p.units[i],n=BigInt(u.spec.cases.length);
    result.set(u.path,Number(id%n));
    id/=n;
  }
  if(id)fail("Check the installation positions.");
  return result;
}

/** Separate ONE named start from every passing start at the proposed limits.
 * The unknown loads are discrete. Reading errors are independent closed
 * intervals, and every measurement has a nonnegative integer price. */
export function panel(p:Plan,tape:Tape,target:Count,focus:Count[],passing:Count[]){
  const list=signals(p);
  const work:Effort={calls:0,states:0,branches:0,visits:0};
  const stats={channels:list.length,proposed:list.filter(s=>s.proposed).length,work};
  const id=p.request.panel?.id??target.first?.toString();
  if(id===undefined)return {...stats,status:"no_target" as const};
  const pinned=expand(BigInt(id),p);
  const verify=tape.oracle(focus,(paths,cases)=>paths.every((v,i)=>pinned.get(v)===cases[i])?0n:undefined);
  if(verify.find(0n)?.id!==BigInt(id))fail("Choose an original combination with the requested outcome and filters.");
  const scope={...stats,id};
  if(!passing.length)return {...scope,status:"no_pass" as const};
  const bits=list.map((_,i)=>1n<<BigInt(i));
  const costs=list.map(s=>s.cost);
  const delta=new Map(p.units.map(v=>[v.path,v.spec.cases.map(()=>0n)]));
  const ranges=list.map(({owner,values,tolerance},i)=>{
    const center=values[pinned.get(owner)!];
    const low=center-tolerance,high=center+tolerance;
    const diff=delta.get(owner)!;
    for(const [j,y] of values.entries())if(y+tolerance<low||y-tolerance>high)diff[j]|=bits[i];
    return {low,high};
  });
  const oracle=tape.oracle(passing,(paths,cases)=>
    paths.reduce((v,path,i)=>v|delta.get(path)![cases[i]],0n));
  const rules:Rule[]=[];
  function get(mask:bigint){
    if(++work.calls>256||(work.visits+=oracle.work)>4000000)throw new Limit();
    return oracle.find(mask);
  }
  function certificate(){
    const circuit=oracle.circuit();
    return circuit?{circuit}:{};
  }
  let lower=0;
  try{
    // Each failed proposal adds a necessary hitting-set clause. If there is
    // no remaining passing witness, a minimum on this subset is also a global
    // minimum. The first empty clause proves no allowed panel can work.
    for(;;){
      const choice=minimum(rules,costs,work);
      lower=choice.cost;
      const found=get(choice.mask);
      if(!found){
        const selected=list.flatMap(({path,unit,cost,tolerance,proposed},i)=>{
          if(!(bits[i]&choice.mask))return [];
          const cause=rules.find(r=>(r.mask&choice.mask)===bits[i]);
          if(!cause)fail("Missing witness for a selected measurement.");
          return [{path,unit,cost,tolerance,proposed,...ranges[i],without:String(cause.fit)}];
        });
        return {...scope,...certificate(),status:"optimal" as const,cost:choice.cost,selected,
          candidates:list.map(({path,proposed,cost})=>({path,proposed,cost})),
          evidence:rules.map(r=>({fit:String(r.fit),different:bits.flatMap((b,i)=>b&r.mask?[i]:[])}))};
      }
      if(!found.mask){
        const alternative=expand(found.id,p);
        const common=list.map(({path,owner,unit,tolerance,values,proposed},i)=>{
          const y=values[alternative.get(owner)!];
          const reading=Math.max(y-tolerance,ranges[i].low);
          if(reading>ranges[i].high||reading>y+tolerance)fail("The measurement intervals no longer overlap.");
          return {path,unit,reading,proposed,tolerance,target:values[pinned.get(owner)!],fit:y};
        });
        return {...scope,...certificate(),status:"overlap" as const,fit:String(found.id),common};
      }
      if(found.mask&choice.mask)fail("A covered counterexample was repeated.");
      rules.push({mask:found.mask,fit:found.id});
    }
  }catch(error){
    if(!(error instanceof Limit))throw error;
    return {...scope,status:"limited" as const,lower,examined:rules.length};
  }
}
export type Panel=ReturnType<typeof panel>;
