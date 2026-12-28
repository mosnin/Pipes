import type { Audit } from "./audit";
export type Side = "left"|"right";
export type Band = {
  name:string; detail:string; amount:number; tone:"stock"|"transit"|"in"|"out"|"direct"|"gap"|"more";
  flow?:string; stage?:string;
};

/** A two-sided stock account. Never connect one source to a particular
 * destination. Aggregate balances carry no such identity. Signed quantities
 * move to the opposite side so every drawn width remains nonnegative. */
export function bands(b:Audit) {
  const sides:{left:Band[];right:Band[]}={left:[],right:[]};
  const opposite=(side:Side)=>side==="left"?"right":"left";
  for(const [column,side] of [["opening","left"],["closing","right"]] as const){
    for(const kind of ["stock","transit"] as const)for(const sign of [1,-1]){
      const entries=b.entries.filter(v=>v.kind===kind&&sign*v[column]>0);
      const amount=entries.reduce((sum,v)=>sum+sign*v[column],0);
      if(!amount)continue;
      const what=kind==="stock"?"Stock":"In transit";
      const when=column==="opening"?"start":"end";
      sides[sign===1?side:opposite(side)].push({
        name:sign===1?what:"Negative "+what.toLowerCase()+" · "+when,
        amount,tone:kind,detail:(sign===1?"":"Negative ")+what.toLowerCase()+" at "+when+" of interval"
      });
    }
  }
  if(b.totals.added)sides.left.push({name:"Added directly",tone:"direct",detail:"Positive adjustments",amount:b.totals.added});
  if(b.totals.removed)sides.right.push({name:"Removed directly",tone:"direct",detail:"Negative adjustments",amount:b.totals.removed});
  for(const s of b.sections){
    if(s.crossing==="internal")continue;
    for(const forward of [true,false]){
      const amount=forward?s.moved.forward:s.moved.reverse;
      if(!amount)continue;
      const entering=forward===(s.crossing==="enter");
      const from=forward?s.from:s.to,to=forward?s.to:s.from;
      sides[entering?"left":"right"].push({
        name:forward?s.name:s.name+" (reverse)",detail:from.path+" → "+to.path,flow:s.flow,stage:s.stage,
        amount,tone:entering?"in":"out"
      });
    }
  }
  const gap=b.totals.residual;
  if(!b.totals.consistent&&gap!==0) {
    sides[gap>0?"left":"right"].push({name:"Unexplained",tone:"gap",detail:"Absolute closing residual",amount:Math.abs(gap)});
  }
  // Reused definitions have identical local labels. Prefer the first
  // differing installed path component over two indistinguishable labels.
  for(const list of [sides.left,sides.right]){
    const repeated=new Map<string,Band[]>();
    for(const band of list){
      if(!band.flow)continue;
      const group=repeated.get(band.name)??[];
      group.push(band);repeated.set(band.name,group);
    }
    for(const group of repeated.values()){
      if(group.length<2)continue;
      const keys=group.map(x=>x.flow!.split("."));
      const varying=keys[0].findIndex((v,i)=>keys.some(key=>key[i]!==v));
      for(const [i,band] of group.entries()){
        const prefix=keys[i][varying]??band.stage??String(i+1);
        const label=prefix.slice(0,1).toUpperCase()+prefix.slice(1).replaceAll("_"," ");
        band.name=label+" · "+band.name;
      }
    }
  }
  return sides;
}

export const amount=(list:Band[])=>list.reduce((n,x)=>n+x.amount,0);
export function collapse(list:Band[],limit:number) {
  if(list.length<=limit)return list;
  const order=list.slice().sort((a,b)=>Number(b.tone==="gap")-Number(a.tone==="gap")||b.amount-a.amount);
  const other=order.slice(limit-1);
  return [...order.slice(0,limit-1),{
    name:other.length+" more",detail:"See all stores and transfers",tone:"more" as const,amount:amount(other)
  }];
}

// Both sides use one quantity scale. The center stacks touch. Only the
// outer gutters receive extra space to hold readable labels.
export function layoutBands(list:Band[],height:number,scale:number) {
  const total=amount(list)*scale,spacing=(height-total)/Math.max(1,list.length);
  const inset=(height-total)/2;
  let offset=inset;
  return list.map((band,i)=>{
    const size=scale*band.amount;
    const middle=offset;
    offset+=size;
    const top=middle-inset+(i+.5)*spacing;
    return {...band,top,middle,size};
  });
}
