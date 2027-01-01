import {z} from "zod";
import {assemble,type Assembly,type Scope} from "../assemble";
import {extract} from "../composition";
import {address,BOUNDS,fail,identifier,join,MAX_QUANTITY,within} from "../format";
import {resolve} from "../modes/compile";
import {compile,drivers,expand,selectors} from "./drivers";
import {plan} from "../modes/study";

export const request=z.strictObject({
  panel:z.strictObject({
    id:z.string().regex(/^(0|[1-9][0-9]{0,24})$/).optional(),
    probes:z.array(z.strictObject({
      definition:identifier,under:address.optional(),count:z.number().int().min(1).max(32),path:address,
      tolerance:z.number().finite().nonnegative(),cost:z.number().int().min(0).max(1e9)
    })).min(1).max(12).optional()
  }).optional(),
  trace:z.enum(["held","local","unknown","miss"]).optional(),
  limits:z.record(identifier,z.number().int().min(0).max(MAX_QUANTITY)).optional(),
  budget:z.number().int().min(0).max(1_000_000_000).optional(),
  prices:z.record(identifier,z.number().int().min(1).max(1_000_000)).optional(),
  observed:z.record(address,z.number().finite()).optional(),
  drivers:drivers.optional(),selectors:selectors.optional()
});
export type Request=z.input<typeof request>;

export type Branch={
  path:string;name:string;id:string;total:bigint;
  amount:number[];exclusive:boolean[];children:Branch[];factor?:number;paths?:string[];
};

function independent(s:Scope){
  // A container may group resource claims, but must not contribute dynamics,
  // cross-boundary tests, signals, ports, failure logic or scheduling.
  const d=s.definition;
  return !!s.children.size&&s.children.size===d.parts.length&&
    !d.links.length&&!d.ports.length&&!d.measures.length&&
    !d.modes&&!d.operating&&!d.protocol&&!d.sharedStocks?.length&&
    !d.contracts?.length&&!d.portContract&&!d.joint&&!d.faults&&
    !d.reservations?.some(r=>typeof r.own==="string");
}

export function prepare(a:Assembly,raw:unknown={}){
  const parsed=request.safeParse(raw);
  if(!parsed.success){
    if(parsed.error.issues.some(e=>e.path[0]==="panel"||e.path[0]==="trace"))
      fail("Choose a trace target, an original decimal ID and bounded probe assignments.");
    if(parsed.error.issues.some(e=>e.path[0]==="drivers"||e.path[0]==="selectors"))fail("Use up to ten shared conditions, each with two or more installations and short lowercase state names.");
    fail("Use nonnegative integer capacities and finite sensor readings.");
  }
  const {selectors:ruleset,...q}=parsed.data;
  if(q.panel&&!q.trace)fail("Choose a trace target for the measurement plan.");
  const units=resolve(a);
  if(ruleset){
    if(q.drivers)fail("Use selectors or explicit condition members in one request.");
    q.drivers=expand(units,ruleset);
  }
  if(!units.length)fail("Add a startup plan before combining installed systems.");
  const rules=q.drivers?compile(units,q.drivers):undefined;
  const pools=a.book.pools??[];
  if(q.budget!==undefined&&(q.limits||!pools.length))fail("Use a budget on a model with pools, without replacement limits.");
  if(q.prices&&q.budget===undefined)fail("Provide a budget when specifying prices.");
  if([...Object.keys(q.limits??{}),...Object.keys(q.prices??{})].some(k=>!pools.some(p=>p.id===k)))
    fail("Use only pools defined in the assembled system.");
  const signals=units.flatMap(({path,spec})=>spec.signals.map(v=>({
    path:join(path,spec.basis[v.index].path),unit:spec.basis[v.index].unit,error:v.tolerance,
    nominal:spec.cases[0].values[v.index]
  })));
  const observed=Object.keys(q.observed??{});
  if(observed.some(path=>!signals.some(s=>s.path===path)))fail("Use only paths from the installed reading list.");
  const catalog:{a:Assembly;count:number;work:number;paths:string[]}[]=[];
  const seen=new Map<string,number>();
  const occurrences:string[]=[];
  let work=0,replays=0,splits=0;
  function visit(scope:Scope):Branch{
    const {path,name,definition:d}=scope;
    const rules=pools.map(p=>d.reservations?.find(r=>r.pool===p.id));
    const amount=rules.map(r=>typeof r?.own==="number"?r.own:0);
    const exclusive=rules.map(r=>r?.mode==="exclusive");
    const base={path,name,id:d.id,amount,exclusive};
    const children=[...scope.children.values()];
    // Branches with no mode sets remain part of a larger coupled study.
    if(independent(scope)&&children.every(c=>units.some(s=>within(s.path,c.path)))){
      ++splits;
      const parts=children.map(visit);
      return {...base,children:parts,total:parts.reduce((p,k)=>p*k.total,1n)};
    }
    const model=path?extract(a,path):a.book;
    const key=JSON.stringify(model);
    let factor=seen.get(key);
    if(factor===undefined){
      const leaf=path?assemble(model):a;
      const {quote}=plan(leaf,{readings:[]});
      if(!quote.complete)fail("The coupled block "+(path||name)+" needs "+quote.total+
        " cases. Keep the shared checks together and reduce the local design space.");
      work+=quote.work;
      if(work>BOUNDS.studyWork)fail("The distinct local models exceed the study work allowance.");
      replays+=quote.tested;
      factor=catalog.length;
      seen.set(key,factor);
      catalog.push({a:leaf,count:quote.tested,work:quote.work,paths:[]});
    }
    const entry=catalog[factor];
    entry.paths.push(path);
    const paths=resolve(entry.a).map(s=>s.path?join(path,s.path):path);
    occurrences.push(...paths);
    return {...base,factor,paths,children:[],total:BigInt(entry.count)};
  }
  const root=visit(a.root);
  if(occurrences.length!==units.length||occurrences.some((p,i)=>p!==units[i].path))
    fail("The local installation order differs from the enclosing system.");
  const quote={total:String(root.total),copies:catalog.reduce((n,v)=>n+v.paths.length,0),
    instances:units.length,models:catalog.length,groups:splits,replays,work,
    pools:pools.length,signals:signals.length,observed:observed.length,
    ...(rules?{drivers:rules.axes.length}:{})};
  return {root,signals,pools,catalog,quote,request:q,rules,units};
}
export type Plan=ReturnType<typeof prepare>;
