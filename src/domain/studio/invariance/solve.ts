import type {Assembly} from "../assemble";
import {compileLimits,format,type Axis,type Model} from "./model";
import {decimal,one,zero,type Q} from "./fraction";
import {at,constant,scale,sum,symbols,value,vertices,type Line,type Point,type Poly} from "./polynomial";

export type Witness=Line&{point:Record<string,Q>;margin:Q};
export type Bound={at:Q;source:Witness};
export type Row={
  id:string;path:string;kind:"initial"|"rate"|"output";side:"lower"|"upper";
  edge:Q;unit:string;worst:Witness;best:Witness;lo?:Bound;hi?:Bound;impossible?:Witness;
  corners:number;support:string[];
};
// Nonnegative margins mean every constraint is satisfied. A vertex contributes
// b + m q >= 0 for the one shared design setting q. This couples all instances
// of a reused controller even if they live in otherwise independent components.
function constraint(model:Model,axis:Axis,kind:Row["kind"],side:Row["side"],p:Poly):Row{
  const {knob,x,w}=model;
  const lower=side==="lower",edge=lower?axis.lo:axis.hi;
  const poly=kind==="rate"
    ?at(p,axis.path,edge,w)
    :sum(p,constant(edge),w,true);
  const inward=lower?poly:scale(poly,one.neg(),w);
  let worst:Witness|undefined,best:Witness|undefined,lo:Bound|undefined,hi:Bound|undefined,impossible:Witness|undefined;
  const before=w.corners;
  vertices(inward,model.box,knob,w,(line,point:Point)=>{
    const margin=value(line,x);
    const record=():Witness=>({...line,margin,point:Object.fromEntries(point)});
    if(!worst||margin.cmp(worst.margin)<0)worst=record();
    if(!best||margin.cmp(best.margin)>0)best=record();
    if(line.m.n===0n){
      if(line.b.n<0n&&(!impossible||line.b.cmp(impossible.b)<0))impossible=record();
      return;
    }
    const bound=line.b.neg().over(line.m);
    if(line.m.n>0n&&(!lo||bound.cmp(lo.at)>0))lo={at:bound,source:record()};
    if(line.m.n<0n&&(!hi||bound.cmp(hi.at)<0))hi={at:bound,source:record()};
  });
  const unit=kind==="rate"?(axis.unit||"1")+"/"+model.timeUnit:axis.unit;
  return {id:kind+"/"+axis.path+"/"+side,kind,path:axis.path,side,edge,unit,
    worst:worst!,best:best!,corners:w.corners-before,support:symbols(inward),
    ...(lo?{lo}:{}),...(hi?{hi}:{}),...(impossible?{impossible}:{})};
}

function simpleInside(lo:Q,hi:Q){
  const middle=lo.plus(hi).over(decimal(2));
  // Prefer a short, interior decimal. Recheck the actual parsed setting.
  for(let p=1;p<=17;p++){
    const n=Number(middle.approx().toPrecision(p));
    const v=decimal(n);
    if(v.cmp(lo)>0&&v.cmp(hi)<0)return v;
    if(lo.cmp(hi)===0&&v.cmp(lo)===0)return v;
  }
  for(const end of [lo,hi]){
    const v=decimal(end.approx());
    if(v.cmp(lo)>=0&&v.cmp(hi)<=0)return v;
  }
}
export function checkLimits(a:Assembly,input:unknown){
  return checkModel(compileLimits(a,input));
}

/** The adaptive solver narrows independent inputs inside this already
 * validated model. All checks retain the original stock faces and outputs. */
export function checkModel(model:Model){
  const {axes,initial,rates,expressions,knob,x,spec,w}=model;
  const rows:Row[]=[];
  const add=(q:Axis,k:Row["kind"],poly:Poly)=>{
    for(const side of ["lower","upper"] as const)rows.push(constraint(model,q,k,side,poly));
  };
  for(const q of axes.values()){
    if(q.kind==="stock")add(q,"rate",rates.get(q.path)!);
    if(q.kind==="output")add(q,"output",expressions.get(q.path)!);
  }
  for(const q of axes.values())if(q.kind==="stock")add(q,"initial",initial.get(q.path)!);
  const failed=rows.filter(r=>r.worst.margin.n<0n);
  const holds=(kind:Row["kind"])=>!failed.some(r=>r.kind===kind);
  const invariant=holds("rate");
  // With an affine dependence on the stock itself, all extrema of the Euler
  // image occur at corners too. At an inward face, the opposite face is one
  // width away. The fastest inward rate sets the upper bound on a single step.
  let step:Q|null=null,stepSource:string|undefined;
  for(const r of rows){
    if(r.kind!=="rate")continue;
    if(r.worst.margin.n<0n){step=zero;stepSource=r.id;break;}
    if(!r.best.margin.n)continue;
    const q=axes.get(r.path)!;
    const limit=q.hi.minus(q.lo).over(r.best.margin);
    if(!step||limit.cmp(step)<0){step=limit;stepSource=r.id;}
  }
  const contradictions=rows.filter(r=>r.impossible).map(r=>r.id);
  const window=(()=>{
    if(!knob)return;
    const q=axes.get(knob)!;
    let lo=q.lo,hi=q.hi;
    for(const row of rows){
      if(row.lo&&row.lo.at.cmp(lo)>0)lo=row.lo.at;
      if(row.hi&&row.hi.at.cmp(hi)<0)hi=row.hi.at;
    }
    const possible=!contradictions.length&&lo.cmp(hi)<=0;
    const chosen=possible?simpleInside(lo,hi):undefined;
    const lower=rows.filter(r=>r.lo?.at.cmp(lo)===0).map(r=>r.id);
    const upper=rows.filter(r=>r.hi?.at.cmp(hi)===0).map(r=>r.id);
    return {path:knob,x,lo,hi,possible,lower,upper,contradictions,...(chosen?{chosen}:{})};
  })();
  const full=1n<<BigInt(spec.stocks.length+spec.inputs.length);
  return {format,spec,status:failed.length?"outside" as const:"holds" as const,
    invariant,initial:holds("initial"),outputs:holds("output"),failures:failed.map(r=>r.id),
    axes:[...axes.values()],rows,...(window?{window}:{}),
    euler:{ceiling:step,source:stepSource,within:step===null||model.step.cmp(step)<=0},
    step:model.step,method:model.method,timeUnit:model.timeUnit,
    work:{corners:w.corners,operations:w.used,globalCorners:full.toString()},
    external_action_authorized:false as const};
}
export type Check=ReturnType<typeof checkLimits>;

export function conditionValues(result:Check,row:Row,w:Witness=row.worst){
  const values:Record<string,Q>={};
  for(const a of result.axes){
    if(a.kind==="output"||a.kind==="setting")continue;
    if(row.kind==="initial"&&a.kind==="stock")continue;
    values[a.path]=row.kind==="rate"&&row.path===a.path?row.edge:w.point[a.path]??a.lo;
  }
  if(result.window)values[result.window.path]=result.window.x;
  return values;
}
