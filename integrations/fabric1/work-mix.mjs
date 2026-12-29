// Finite-population bounds. The only inputs are counts, a reference
// distribution, a permitted redistribution and an improvement target.
// Pure, synchronous and suitable for a local browser or an offline agent.
const unit=10000;
const format="fabric1.admissions.v1";
const fail=(test,message)=>{if(!test)throw new Error(message);};
const whole=(x,min=0,max=10000000)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const record=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const fields=(x,names)=>record(x)&&Object.keys(x).every(k=>names.includes(k));
const sum=items=>items.reduce((a,b)=>a+b,0);
const total=items=>items.reduce((a,b)=>a+b,0n);
const cmp=(x,y)=>x<y?-1:x>y?1:0;
const sign=([a,b])=>a>0n?1:b<0n?-1:0;
function gcd(x,y){while(y)[x,y]=[y,x%y];return x;}
function lcm(x,n){if(!n)return x;const y=BigInt(n);return x/gcd(x,y)*y;}
function dot(rates,weights){return total(rates.map((d,i)=>d*BigInt(weights[i])));}
function nTuple(x){
  fail(Array.isArray(x)&&x.length===3&&whole(x[0])&&whole(x[1])&&whole(x[2])&&x[1]+x[2]<=x[0],
    "Use starts, delivered and unresolved. The last two counts must fit inside starts.");
  return [x[0],x[1],x[2]];
}
function validate(file){
  fail(fields(file,["format","groups"])&&file.format===format&&Array.isArray(file.groups)&&
    file.groups.length>0&&file.groups.length<=100,"Use a Fabric1 admissions file with 1 to 100 groups.");
  const groups=Array.from(file.groups,g=>{
    fail(fields(g,["before","after"]),"Each group needs just before and after counts.");
    const before=nTuple(g.before),after=nTuple(g.after);
    fail(before[0]+after[0]>0,"Remove groups with no starts in either period.");
    return {before,after};
  });
  for(const k of ["before","after"])
    fail(groups.some(g=>g[k][0]>0),"Include at least one start in each period.");
  return groups;
}

// Extract only the counts. Use the order of the trigger rows as a local
// concordance. Never forward names, exception IDs, costs or raw executions.
export function activationCounts(data,expected){
  fail(record(data)&&typeof expected==="string"&&expected.length>0&&expected.length<=160&&
    data.id===expected,"Check the activation ID before comparing periods.");
  fail(["complete","pending","missing_trigger"].includes(data.phase)&&
    Array.isArray(data.groups)&&data.groups.length>0&&data.groups.length<=100,
    "Wait for two full admission windows.");
  const seen=new Set();
  function part(w){
    fail(record(w)&&["count","delivered","open","corrected","failed","canceled"].every(k=>whole(w[k],0,100))&&
      w.count===w.delivered+w.open+w.corrected+w.failed+w.canceled,"Recheck activation counts.");
    return [w.count,w.delivered,w.open];
  }
  const groups=Array.from(data.groups,g=>{
    fail(record(g)&&typeof g.group==="string"&&!!g.group.trim()&&!seen.has(g.group),"Each trigger must appear once.");
    seen.add(g.group);
    return {before:part(g.before),after:part(g.after)};
  });
  const n=sum(groups.map(g=>g.before[0]));
  fail(whole(n,5,100)&&sum(groups.map(g=>g.after[0]))===n,"Activation windows must have equal size.");
  const pending=groups.some(g=>g.before[2]||g.after[2]);
  const missing=groups.some(g=>g.before[0]&&!g.after[0]);
  fail(data.phase===(pending?"pending":missing?"missing_trigger":"complete"),"Recheck the activation phase.");
  return {format,groups:validate({format,groups})};
}

// Do every ordering, transfer and threshold comparison in integers.
// Project ratios to floating point only at the presentation boundary.
// A common denominator may have hundreds of digits.
function ratio(x,n){
  if(x===0n)return 0;
  const positive=x<0n?-x:x;
  const digits=BigInt(Math.max(0,n.toString().length-positive.toString().length)+17);
  const v=(positive*10n**digits)/n;
  return (x<0n?-1:1)*Number(v.toString()+"e-"+digits);
}
function ordered(options,groups){
  fail(fields(options,["reference","targetBP","shiftBP","weights"]),"Check the work mix settings.");
  const {reference="before",targetBP=0,shiftBP=0,weights}=options;
  fail(whole(targetBP,-unit,unit)&&whole(shiftBP,0,unit),"Use whole basis points for the target and allowed shift.");
  fail(["before","after","pooled","equal","custom"].includes(reference),"Choose a reference mix.");
  if(reference==="custom"){
    fail(Array.isArray(weights)&&weights.length===groups.length&&Array.from(weights).every(q=>whole(q))&&sum(weights)>0,
      "Use one nonnegative weight per group with a positive total.");
    return {reference,targetBP,shiftBP,weights:Array.from(weights)};
  }
  fail(weights===undefined,"Use custom reference for supplied weights.");
  return {reference,targetBP,shiftBP,weights:groups.map(g=>reference==="equal"?1:
    reference==="pooled"?g.before[0]+g.after[0]:g[reference][0])};
}

// The radius is half the L1 distance. For the upper extreme, move
// reference mass from the lowest scores to a greatest score. Every
// remaining donor is no better than a later one. Reverse for the lower
// extreme. Stop at ties. A point may spend less than the full budget.
function extreme(rates,base,increase){
  const order=rates.map((_,i)=>i).sort((a,b)=>(increase?1:-1)*cmp(rates[a],rates[b])||a-b);
  const sink=order.at(-1);
  const denominator=sum(base);
  const initial=dot(rates,base);
  const changes=[];
  let at=0,value=initial;
  for(const source of order){
    const slope=rates[sink]-rates[source];
    if(!slope)break;
    if(!base[source])continue;
    changes.push({at,value,slope,source,length:base[source]});
    at+=base[source];value+=slope*BigInt(base[source]);
  }
  function score(bp){
    const amount=bp*(denominator/unit);
    let lo=0,hi=changes.length;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(changes[mid].at+changes[mid].length<=amount)lo=mid+1;else hi=mid;
    }
    if(lo===changes.length)return value;
    const c=changes[lo];
    return c.value+c.slope*BigInt(amount-c.at);
  }
  function witness(bp){
    const cap=bp*(denominator/unit);
    const weights=base.slice(),moves=[];
    for(const c of changes){
      if(c.at>=cap)break;
      const amount=Math.min(cap-c.at,c.length);
      weights[c.source]-=amount;weights[sink]+=amount;
      moves.push([c.source,sink,amount/denominator]);
    }
    // Fractional-knapsack dual in the integer units of the table.
    // At any price lambda >= 0 the gain of an admissible transfer is
    // bounded by lambda * cap + sum(max(gain_i-lambda,0)*base_i).
    // Use the marginal recipient price. Equality certifies optimality,
    // including zero shifts, partial donors, ties and unused capacity.
    const gain=i=>increase?rates[sink]-rates[i]:rates[i]-rates[sink];
    const marginal=changes.find(c=>c.at+c.length>cap);
    const price=marginal?gain(marginal.source):0n;
    const bound=price*BigInt(cap)+total(base.map((q,i)=>{
      const d=gain(i)-price;
      return d>0n?d*BigInt(q):0n;
    }));
    const achieved=score(bp);
    const distance=sum(base.map((w,i)=>Math.abs(w-weights[i])));
    fail(price>=0n&&rates.every((_,i)=>gain(i)>=0n)&&distance<=2*cap&&
      dot(rates,weights)===achieved&&sum(weights)===denominator&&weights.every(w=>w>=0)&&
      (increase?achieved-initial:initial-achieved)===bound,"Could not certify the selected mix.");
    return {shares:weights.map(w=>w/denominator),moved:distance/2/denominator,moves};
  }
  function knots(scale){
    const points=changes.map(c=>[c.at/denominator,ratio(c.value,scale)]);
    if(at<denominator)points.push([at/denominator,ratio(value,scale)]);
    points.push([1,ratio(value,scale)]);
    return points;
  }
  return {score,witness,knots};
}
function first(predicate){
  if(!predicate(unit))return null;
  let lo=0,hi=unit;
  while(lo<hi){
    const mid=(lo+hi)>>1;
    if(predicate(mid))hi=mid;else lo=mid+1;
  }
  return lo;
}

export function caseMix(file,options={}){
  const groups=validate(file);
  const {reference,targetBP,shiftBP,weights}=ordered(options,groups);
  const starts=["before","after"].map(k=>sum(groups.map(g=>g[k][0])));
  const base=weights.map(w=>w*unit),size=sum(base);
  const denom=[...starts,...groups.flatMap(g=>[g.before[0],g.after[0]])].reduce(lcm,1n);
  const divisor=BigInt(size)*denom;
  const target=BigInt(targetBP)*BigInt(size/unit)*denom;
  const rate=([n,done,open])=>n?[BigInt(done)*(denom/BigInt(n)),BigInt(done+open)*(denom/BigInt(n))]:[0n,denom];
  const sides=groups.map(g=>[rate(g.before),rate(g.after)]);
  const differences=sides.map(([a,b])=>[b[0]-a[1],b[1]-a[0]]);
  const lower=extreme(differences.map(d=>d[0]),base,false);
  const upper=extreme(differences.map(d=>d[1]),base,true);
  const at=bp=>[lower.score(bp),upper.score(bp)];
  const fixed=at(0),bounded=at(shiftBP);
  const joint=at(unit);
  function span(values,d=divisor){return values.map(x=>ratio(x,d));}
  // Percentage of starts in each period is fixed by admission counts.
  // For the exact contribution of changed shares, combine coefficients
  // before taking endpoints. Subtracting two interval summaries can put
  // the same unresolved start on opposite sides of one expression.
  function contrast(change){
    let low=0n,high=0n;
    for(const [i,g] of groups.entries())for(const [j,k] of ["before","after"].entries()){
      const [count,delivered,open]=g[k];
      const m=denom/BigInt(starts[j])*BigInt(size);
      const a=BigInt(delivered)*m;
      const b=BigInt(delivered+open)*m;
      const adjustment=change?BigInt(base[i]):0n;
      const coefficient=BigInt(count)*BigInt(size)-adjustment*BigInt(starts[j]);
      const x=a-adjustment*sides[i][j][0],y=b-adjustment*sides[i][j][1];
      const pair=coefficient<0n?[y,x]:[x,y];
      if(j===1){low+=pair[0];high+=pair[1];}
      else{low-=pair[1];high-=pair[0];}
    }
    return [low,high];
  }
  const observed=contrast(false);
  const verdict=bounded[0]>=target?"holds":bounded[1]<target?"misses":"unresolved";
  const reversing=(range)=>sign(observed)*sign(range)===-1;
  return {
    format:"fabric1.work-mix.v1",reference,shiftBP,targetBP,verdict,starts,
    open:["before","after"].map(k=>sum(groups.map(g=>g[k][2]))),
    missingBefore:groups.flatMap((g,i)=>g.before[0]?[]:[i]),
    missingAfter:groups.flatMap((g,i)=>g.after[0]?[]:[i]),
    unresolved:groups.flatMap((g,i)=>g.before[2]+g.after[2]?[i]:[]),
    unsupported:sum(base.filter((_,i)=>!groups[i].before[0]||!groups[i].after[0]))/size,
    raw:span(observed),fixed:span(fixed),composition:span(contrast(true)),bounded:span(bounded),any:span(joint),
    reverses:reversing(fixed),reversesThroughout:reversing(bounded),
    firstMissBP:first(bp=>lower.score(bp)<target),firstHitBP:first(bp=>upper.score(bp)>=target),
    referenceShares:base.map(q=>q/size),
    groups:sides.map(([a,b],i)=>({before:span(a,denom),after:span(b,denom),difference:span(differences[i],denom)})),
    lower:lower.witness(shiftBP),upper:upper.witness(shiftBP),
    lines:[lower.knots(divisor),upper.knots(divisor)],
    curve:Array.from({length:21},(_,i)=>[i*500,...span(at(i*500))]),
    external_action_authorized:false
  };
}

export function mixReview(file,options={}){
  const counts={format,groups:validate(file)};
  const result=caseMix(counts,options);
  const {reference,targetBP,shiftBP}=result;
  const settings={reference,targetBP,shiftBP,...(reference==="custom"?{weights:Array.from(options.weights)}:{})};
  return {format:"fabric1.work-mix-review.v1",counts,settings,result,external_action_authorized:false};
}

function same(a,b,depth=0){
  if(a===b)return true;
  if(depth>10||!record(a)&&!Array.isArray(a)||!record(b)&&!Array.isArray(b)||Array.isArray(a)!==Array.isArray(b))
    return false;
  if(Array.isArray(a)&&a.length!==b.length)return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k],depth+1));
}
export function readMixReview(file){
  fail(file?.format==="fabric1.work-mix-review.v1","Choose an exported work mix review.");
  const result=mixReview(file.counts,file.settings);
  fail(same(result,file),"The review does not agree with the submitted counts and settings.");
  return result;
}
