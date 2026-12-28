// Keep the extremes in temporal order. A brief excursion must survive
// even when many years of samples share a few screen pixels.
export function extrema(v:readonly number[],buckets=540):number[]{
  if(!Number.isSafeInteger(buckets)||buckets<1)throw RangeError("Choose a positive bucket count.");
  if(!v.length)return [];
  const stride=Math.max(1,Math.ceil(v.length/buckets));
  const picks=new Set<number>([0]);
  for(let i=0;i<v.length;i+=stride){
    let peak=i,low=i;
    for(let j=i+1;j<Math.min(v.length,i+stride);j++){
      if(v[j]<v[low])low=j;
      if(v[j]>v[peak])peak=j;
    }
    picks.add(Math.min(low,peak));picks.add(Math.max(low,peak));
  }
  picks.add(v.length-1);
  return [...picks];
}
