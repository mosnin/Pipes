// Anytime-valid intervals for a constant multiplicative intensity per
// observed hour at risk. Assumes predictable exposure and observation.
// The same fixed mixture is used on every reading. No data-fitted prior.
// For a single null r with n exits and exposure t, integrate
// exp((r-z)t) (z/r)^n against Exp(rate=b), then mix the five choices of b.
// Inverting the likelihood ratio at k/alpha covers k clocks simultaneously.
const hours=[1/60,1,24,168,8760];
function mixtureMinimum(n:number,t:number){
  let factorial=0;
  for(let i=2;i<=n;i++)factorial+=Math.log(i);
  // Value at the MLE. Keep the small difference of two large
  // log-likelihoods separate from the inversion.
  const peak=n?factorial+n-n*Math.log(n):0;
  const logs=hours.map(b=>peak-Math.log1p(t/b)-n*Math.log1p(b/t));
  const top=Math.max(...logs);
  return top+Math.log(logs.reduce((s,x)=>s+Math.exp(x-top),0)/hours.length);
}
function loss(n:number,x:number){
  if(!n)return x;
  if(x<=0)return Infinity;
  const v=(x-n)/n;
  return v<-.5?x-n+n*(Math.log(n)-Math.log(x)):n*(v-Math.log1p(v));
}
export const levels=[.90,.95,.99] as const;
export type Coverage=typeof levels[number];
export function interval(n:number,hours:number,count:number,coverage:Coverage){
  if(!Number.isInteger(n)||n<0||n>100000||!Number.isFinite(hours)||hours<0||hours>2e7||
    (n>0&&hours===0)||!Number.isInteger(count)||count<1||count>48||!levels.includes(coverage))
    throw Error("Invalid exposure totals.");
  if(hours===0)return {low:0,high:null,rate:null};
  const cutoff=Math.log(count/(1-coverage))-mixtureMinimum(n,hours);
  if(n===0)return {low:0,high:cutoff/hours,rate:0};
  let low=0,hi=n;
  // Return outer endpoints, including equality in the interval.
  for(let i=0;i<90;i++){
    const mid=(low+hi)/2;
    if(loss(n,mid)>cutoff)low=mid;else hi=mid;
  }
  let inner=n,high=n*2;
  while(loss(n,high)<=cutoff)high*=2;
  for(let i=0;i<75;i++){
    const mid=(inner+high)/2;
    if(loss(n,mid)>cutoff)high=mid;else inner=mid;
  }
  return {low:low/hours,high:high/hours,rate:n/hours};
}
