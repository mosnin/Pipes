import { z } from "zod";
import { inspectOrigin } from "../origins/agent";
import { balanceId } from "./record";
import type { Assembly } from "../assemble";
import { evaluate, type Settings } from "../evaluate";
import { address, fail } from "../format";
import { releaseId } from "../release";
import { audit } from "./audit";
import { accounts, checkSelection, choose, covers, inside } from "./catalog";


const index = z.number().int().min(0).max(20000);
const options = z.strictObject({
  view:z.enum(["summary","quantities","stores","crossings","links","history"]).default("summary"),
  stock:address.optional(), also:z.array(address).max(31).default([]), first:index.optional(), last:index.optional(),
  origin:z.record(z.string(),z.unknown()).optional(),
  expected:z.string().regex(/^fb_[0-9a-f]{64}$/).optional()
});

type Args = {
  balance:unknown; path?:string; settings?:Settings; exercise?:string; offset?:number; limit?:number;
};

export async function inspectBalance(a:Assembly,args:Args){
  const parsed=options.safeParse(args.balance);
  if(!parsed.success)fail(parsed.error.issues[0]?.message??"Check the balance options.");
  const {view,stock,also,expected,first,last,origin}=parsed.data;
  if(origin&&view!=="summary")fail("Set the view inside balance.origin for tracing requests.");
  const {path="",offset=0,limit=12,exercise,settings}=args;
  if(view==="summary"&&(!origin||!origin.view||origin.view==="summary")&&(args.offset!==undefined||args.limit!==undefined))fail("Paging requires a detailed balance view.");
  function page<T>(rows:T[]){
    const items:T[]=[];
    let budget=20000;
    for(let i=offset;i<Math.min(rows.length,offset+limit);i++){
      const bytes=new TextEncoder().encode(JSON.stringify(rows[i])).length+1;
      if(bytes>budget&&items.length)break;
      items.push(rows[i]);budget-=bytes;
    }
    const end=offset+items.length;
    return {total:rows.length,items,next:end<rows.length?end:undefined};
  }
  const roots=checkSelection(a,path,also);
  const source=await releaseId(a.book);
  const sets=accounts(a);
  if(view==="quantities"){
    if([stock,first,last,expected,exercise,settings].some(x=>x!==undefined))
      fail("List quantities on the system before choosing a stock, settings, interval or run.");
    return {source,...page(sets.filter(s=>covers(s,path,also)).map(s=>({
      stock:s.anchor,unit:s.unit,typed:s.typed,
      stocks:s.stocks.filter(p=>inside(p,path,also)).length,
      transit:s.channels.filter(c=>c.transit&&inside(c.transit,path,also)).length
    })))};
  }
  const group=choose(a,path,stock,also,sets);
  const report=evaluate(a,settings,false,"trace",exercise);
  const result=audit(report.run,group,path,first,last,also);
  const id=await balanceId(source,result,settings,exercise);
  if(expected&&expected!==id)fail("The balance calculation changed. Review the source, settings, selection and interval.");
  if(origin)return inspectOrigin(origin,report.run,group,result,source,id,page);
  const {history:h,sections,entries,totals}=result;
  const common={id,unit:group.unit};
  if(view==="stores")return {...common,...page(entries.map(({name:_name,owner:_owner,...item})=>item))};
  if(view==="links"||view==="crossings"){
    const rows=sections.filter(l=>view==="links"||l.crossing!=="internal");
    return {...common,...page(rows.map(s=>({
      flow:s.flow,stage:s.stage,from:s.from.path,to:s.to.path,crossing:s.crossing,...s.moved
    })))};
  }
  if(view==="history")return {...common,columns:["step","time","visible","transit","net","adjustment","residual"],
    ...page(h.times.map((time,i)=>[result.first+i,time,h.visible[i],h.transit[i],h.net[i],h.adjusted[i],h.gap[i]]))};
  const failed=entries.filter(e=>!e.consistent),negative=entries.filter(e=>e.low<0);
  const crossings=sections.filter(s=>s.crossing!=="internal");
  return {...common,source,roots,stock:group.anchor,typed:group.typed,
    interval:[result.first,result.last],time:[result.start,result.stop,a.book.time.unit],
    stores:entries.length,links:result.links,crossings:crossings.length,
    negative:negative.length,firstNegative:negative[0]?.path,discrepancies:failed.length,firstDiscrepancy:failed[0]?.path,
    model:{passed:report.passed,tested:report.tested,negativeStocks:report.negatives.length,warnings:report.run.problems.length,
      ...(report.events?{scenario:report.events.id,ok:report.events.ok}:{})},
    ...totals};
}
