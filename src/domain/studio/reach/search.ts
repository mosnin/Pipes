import {z} from "zod";
import {type Assembly,assemble} from "../assemble";
import {applySettings,sameContent} from "../composition";
import {fail,ModelError} from "../format";
import {decimal,one,Q,zero} from "../invariance/fraction";
import {maxWork} from "./bounds";
import {solve,type Analysis,type Status} from "./solve";

export const search=z.strictObject({
  divisions:z.union([z.literal(4),z.literal(8),z.literal(16),z.literal(32),z.literal(64)]),
  budget:z.number().int().min(1).max(128)
});
export type Search=z.output<typeof search>;
export type Trial={id:number;path:string;from?:number;to:number;value?:number;tick:number;
  status:Status|"invalid";reason?:string;first?:number;by?:Q;peak?:(Q|undefined)[]};
export function amount(from:number,to:number,i:number,n:number){
  if(i===n)return to;
  const start=decimal(from),end=decimal(to);
  const v=start.plus(end.minus(start).times(new Q(BigInt(i),BigInt(n)))).approx();
  if(!Number.isFinite(v)||v===from)fail("This step does not give a distinct setting.");
  const t=decimal(v).minus(start).over(end.minus(start));
  if(t.cmp(zero)<=0||t.cmp(one)>0)fail("The stored value leaves the declared range.");
  return v;
}
export function work(p:Analysis){
  const n=p.states.length;
  return Math.max(1,Math.min(128,Math.floor(2*maxWork/(p.grid.count*n**3))));
}
export function tryChange(a:Assembly,p:Analysis,path:string,value:number){
  const model=assemble(applySettings(a,{[path]:value}));
  if(model.controls.get(path)!==value||!sameContent(a.book.propagation,model.book.propagation))
    fail("A change affected the load plan or lost its stored value.");
  const result=solve(model,p.grid);
  if(!sameContent(p.coordinates,result.coordinates)||result.unit!==p.unit)
    fail("A change affected state coordinates or the clock.");
  return {model,result};
}

/** Compare one setting at a time. Each fraction is checked on the
 * complete model. A smaller unresolved fraction blocks any optimality
 * claim even when the first verified change is an admissible draft. */
export function explore(a:Assembly,p:Analysis,q:Search){
  const {divisions,budget}=q;
  if(!p.plan.options.length||p.status==="within"||p.status==="unrated")
    fail("Use an unresolved or breached plan with setting ranges.");
  const cap=work(p),limit=Math.min(cap,budget);
  const rows:Trial[]=[];
  for(let i=1;i<=divisions;i++){
    for(const {path,to} of p.plan.options){
      if(rows.length>=limit)return {rows,cap,stop:cap<budget?"work_limit" as const:"budget" as const};
      const from=a.controls.get(path);
      const row:Trial={id:rows.length,path,from,to,tick:i,status:"invalid"};
      try{
        if(from===undefined||to===from)fail("Choose an independent setting and a distinct endpoint.");
        row.value=amount(from,to,i,divisions);
        const {result}=tryChange(a,p,path,row.value);
        const first=result.states.find(s=>s.status==="breach");
        row.status=result.status;
        if(first){row.first=first.i;row.by=first.hitBy;}
        if(result.status==="within"){
          row.peak=result.states.map(s=>s.peak);
          rows.push(row);
          const least=rows.every(r=>r.tick===i||r.status==="breach")&&p.status==="breach";
          return {rows,cap,stop:"verified" as const,pick:row,least};
        }
      }catch(e){
        if(!(e instanceof ModelError))throw e;
        row.reason=e.message;
      }
      rows.push(row);
    }
  }
  return {rows,cap,stop:"exhausted" as const};
}
