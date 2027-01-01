import {fail} from "../format";
import {one,zero,type Q} from "../invariance/fraction";
import {Budget,oracle,type Halfspace,type Term} from "../joint/simplex";
import {limits,places,values,type Axis,type Form,type Rule} from "./model";

export class Effort extends Budget{
  spend(amount:number){
    this.operations+=amount;
    if(this.operations>10_000_000||this.pivots>8192||this.queries>2048)
      fail("Port checks reached the calculation budget. Check a smaller component or reduce the number of clauses.");
  }
}
export type Support={row:Rule;weight:Q};
export type Bound={
  value:Q;point:Map<string,Q>;margin:Q;
  objective:Form;terms:Support[];
};
export type Space={
  axes:Axis[];rows:Rule[];available:(rule:Rule)=>boolean;peak:(rule:Rule)=>Bound
};

export function space(where:string,axes:Axis[],extra:Rule[],budget:Effort):Space{
  if(axes.length>48)fail("Use at most 48 independent inputs and child outputs in "+where+".");
  const names=new Map(axes.map((p,i)=>[p.id,i]));
  if(names.size!==axes.length)fail("Ambiguous input or output name in "+where+".");
  const available=(r:Rule)=>places(r.lhs).every(k=>names.has(k));
  const box=limits(axes);
  // The simplex starts with all axis lower bounds. The unshifted
  // inequalities are kept for the returned dual certificate.
  const rows=[...box.filter((_,i)=>!(i%2)),...box.filter((_,i)=>i%2),...extra];
  const coeff=(form:Form)=>axes.map(p=>form.get(p.id)??zero);
  const vector=(r:Rule):Halfspace=>({a:coeff(r.lhs),b:r.max.minus(r.lhs.get("")??zero)});
  if(!rows.every(available))fail("Missing upstream guarantee in "+where+".");
  const terms=(dual:Term[])=>dual.map(t=>({row:rows[t.row],weight:t.multiplier}));
  const impossible=(terms:Support[],gap:Q)=>fail("No feasible values in "+where+". "+
    terms.map(t=>t.weight+" × "+t.row.name).join(" + ")+" gives 0 ≤ "+gap.neg()+".");
  const solve=axes.length?oracle(rows.map(vector),axes.length,budget):undefined;
  if(solve){
    const feasible=solve(axes.map(()=>zero));
    if(feasible.status==="infeasible")impossible(terms(feasible.dual),feasible.gap);
  }else{
    for(const row of rows){
      const gap=(row.lhs.get("")??zero).minus(row.max);
      if(gap.n>0n)impossible([{row,weight:one}],gap);
    }
  }
  function peak(r:Rule):Bound{
    if(!available(r))return fail("A required output is unavailable at "+where+".");
    const answer=solve?.(coeff(r.lhs).map(q=>q.neg()));
    if(answer?.status==="infeasible")return impossible(terms(answer.dual),answer.gap);
    const point=new Map(axes.map((p,i)=>[p.id,answer!.x[i]]));
    const value=values(r.lhs,point);
    if(value.cmp((r.lhs.get("")??zero).minus(answer?.cost??zero)))fail("Unverified maximum at "+where+".");
    const checked=answer?terms(answer.dual):[];
    // Each cited support must be tight at the returned assignment.
    if(checked.some(t=>values(t.row.lhs,point).cmp(t.row.max)))fail("A support does not attain its bound.");
    return {value,point,margin:r.max.minus(value),objective:r.lhs,terms:checked};
  }
  return {axes,rows,available,peak};
}
