import {z} from "zod";
import {sameContent} from "../composition";
import {fail} from "../format";
import type {EditRow,Picks} from "./reconcile";
import type {Outcome} from "./review";

export const checks=["capacity","settings","events","signals","targets"] as const;
export type Criterion=typeof checks[number];
export const titles:Record<Criterion,string>={
  capacity:"Shared limits",settings:"Installed settings",events:"Event behavior",
  signals:"Sampled responses",targets:"Measurement targets"
};
export const searchSchema=z.strictObject({
  groups:z.array(z.strictObject({
    edits:z.array(z.string().regex(/^c[1-9][0-9]{0,5}$/)).min(1).max(32),
    cost:z.number().int().min(1).max(1_000_000)
  })).max(8),
  checks:z.array(z.enum(checks)).min(1).max(checks.length)
});
export type Menu=z.infer<typeof searchSchema>;
export type Group=Menu["groups"][number];
export type Trial={
  mask:number;cost:number;failed:Criterion[];unknown:Criterion[];
  invalid?:string;bounded?:boolean;
  over?:number;examples?:number;samples?:number;misses?:number;
};
export function enabledChecks(r:Outcome){
  return checks.filter(c=>{
    if(c==="capacity")return !!r.pools.length;
    if(c==="settings")return !!r.controls.length;
    if(c==="events")return !!r.language;
    if(c==="signals")return r.replay.status!=="none";
    return !!r.replay.grids.some(g=>g.measures.length||g.checked.some(v=>v.negative||v.tested));
  });
}
export function candidateEdits(rows:EditRow[]){
  return rows.filter(r=>!r.unresolved&&r.choice!=="base"&&!sameContent(r.value,r.values[0]));
}
export function defaultMenu(rows:EditRow[],r:Outcome):Menu{
  const changes=candidateEdits(rows);
  const defaults=changes.filter(x=>!x.choice&&x.detail!=="order"&&(x.action==="left"||x.action==="right"));
  const groups=defaults.slice(0,4).map(({id})=>({edits:[id],cost:1}));
  return {groups,checks:enabledChecks(r)};
}
export function readMenu(input:unknown,rows:EditRow[],r:Outcome):Menu{
  const data=searchSchema.safeParse(input);
  if(!data.success)return fail("Choose one or more checks and up to eight groups, each with one to 32 changes and a positive whole cost.");
  const menu=data.data,ids=new Set(candidateEdits(rows).map(x=>x.id));
  if(menu.checks.some(c=>!enabledChecks(r).includes(c))||new Set(menu.checks).size!==menu.checks.length)
    fail("Choose distinct checks available on the combined version.");
  const count=new Set(Object.keys(r.picks));
  for(const group of menu.groups)for(const id of group.edits){
    if(!ids.delete(id))fail("Use each active change in at most one group.");
    count.add(id);
  }
  if(count.size>256)fail("The choices and retractable edits together must fit 256 fields.");
  return menu;
}
export function selected(groups:Group[],mask:number){
  return groups.filter((_,i)=>Boolean(mask&(1<<i))).flatMap(({edits})=>edits);
}
export function proposal(groups:Group[],mask:number,picks:Picks):Picks{
  return {...picks,...Object.fromEntries(selected(groups,mask).map(key=>[key,"base"]))};
}
export function masks(groups:Group[]){
  return Array.from({length:1<<groups.length},(_,mask)=>({
    mask,cost:groups.reduce((s,g,i)=>s+((mask&(1<<i))?g.cost:0),0)
  })).sort((a,b)=>a.cost-b.cost||a.mask-b.mask);
}
export function verdict(t:Trial){
  return t.invalid?"invalid":t.failed.length?"failed":t.unknown.length?"unknown":"passed";
}

const subset=(a:number,b:number)=>(a&b)===a;
/** The mask records withdrawals. A smaller mask of withdrawals retains
 * a larger set of changes. Enumerate proper subsets in either direction:
 * combined behavior need not be monotone. Invalid combinations are not
 * programs. Unresolved tests can disprove a claim of minimality. */
export function summarize(menu:Menu,trials:Trial[]){
  const full=(1<<menu.groups.length)-1;
  const valid=trials.filter(t=>!t.invalid);
  const pass=valid.filter(t=>verdict(t)==="passed").sort((a,b)=>a.cost-b.cost||a.mask-b.mask);
  const open=valid.filter(t=>verdict(t)==="unknown");
  const best=pass[0]?.cost;
  const lower=Math.min(best??Infinity,...open.map(o=>o.cost));
  const status=best!==undefined&&best===lower?"minimum":open.length?"incomplete":"impossible";
  const options=pass.filter(t=>!pass.some(u=>u!==t&&subset(u.mask,t.mask))).map(t=>({
    mask:t.mask,cost:t.cost,minimal:!open.some(u=>subset(u.mask,t.mask))
  }));
  const cores=menu.checks.flatMap(check=>{
    const failed=valid.filter(t=>t.failed.includes(check));
    return failed.filter(t=>!failed.some(u=>u!==t&&subset(t.mask,u.mask))).map(t=>{
      // A one-group restoration that clears this failure is useful
      // positive evidence against monotonicity. Other checks may fail.
      const reversed=valid.filter(u=>{
        const extra=t.mask^u.mask;
        return extra!==0&&!(extra&(extra-1))&&subset(u.mask,t.mask)&&
          !u.failed.includes(check)&&!u.unknown.includes(check);
      }).map(u=>t.mask^u.mask);
      return {check,keep:full^t.mask,minimal:!valid.some(u=>u.unknown.includes(check)&&subset(t.mask,u.mask)),reversed};
    });
  });
  const unknown=valid.filter(t=>t.unknown.length).length;
  return {status,best,lower:Number.isFinite(lower)?lower:undefined,
    complete:unknown===0,minimums:pass.filter(t=>t.cost===best).length,
    tiedComplete:best!==undefined&&open.every(t=>t.cost>best),
    passed:pass.length,failed:valid.filter(t=>t.failed.length).length,
    invalid:trials.length-valid.length,unresolved:open.length,unknown,
    options,cores} as const;
}
