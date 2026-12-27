/** The axes are always normal, slow and outage. Weights are percentages.
 * Rates are probabilities. Keep full precision until drawing the result. */
export type Triple = [number,number,number];
export type Polygon = Triple[];
export const ordinary: Triple = [70,20,10];
export const regimes = ["normal","slow","outage"] as const;
export const simplex: Polygon = [[100,0,0],[0,100,0],[0,0,100]];
const axes = [0,1,2] as const;
const close = (a: Triple,b: Triple) => axes.every(i=>Math.abs(a[i]-b[i])<1e-9);
export const mean = (p: Triple,f: Triple) => (p[0]*f[0]+p[1]*f[1]+p[2]*f[2])/100;
export const distance = (p: Triple,q: Triple) =>
  (Math.abs(p[0]-q[0])+Math.abs(p[1]-q[1])+Math.abs(p[2]-q[2]))/2;

export function checkMix(p:Triple,shift:number) {
  if(!Array.isArray(p)||p.length!==3||axes.some(i=>!Number.isInteger(p[i])||p[i]<0||p[i]>100)||
    p[0]+p[1]+p[2]!==100||!Number.isInteger(shift)||shift<0||shift>100)
    throw new Error("Use three whole percentages totaling 100 and a shift from 0 to 100.");
}

/** On the probability simplex the total variation budget is the amount
 * that can move. Fill a least successful regime, taking first from the
 * most successful. One destination always has room for every useful move.
 * No mass needs to travel between equal rates. This also produces a witness. */
export function adverse(center:Triple,rates:Triple,shift:number) {
  const weights:Triple=[...center];
  const [low,mid,high]=[...axes].sort((a,b)=>rates[a]-rates[b]||a-b);
  let remaining=shift;
  for(const i of [high,mid]){
    if(rates[i]===rates[low])continue;
    const move=Math.min(weights[i],remaining);
    weights[i]-=move;
    weights[low]+=move;
    remaining-=move;
  }
  return {weights,rate:mean(weights,rates),moved:shift-remaining};
}

/** Largest whole percentage-point radius with every direction admissible.
 * null means even the center misses the target. 100 covers the simplex. */
export function tolerance(center:Triple,rates:Triple,target:number) {
  let yes=-1,no=101;
  while(no-yes>1){
    const at=Math.floor((yes+no)/2);
    if(adverse(center,rates,at).rate>=target)yes=at;
    else no=at;
  }
  return yes<0?null:yes;
}

/** Half-plane clipping in barycentric coordinates. Keep lower-dimensional
 * faces, including a single qualifying mix. The graph is informational.
 * Eligibility is always evaluated directly, without drawing tolerances. */
export function clip(incoming:Polygon,score:(p:Triple)=>number):Polygon {
  const next:Polygon=[];
  const add=(p:Triple)=>{if(!next.some(q=>close(q,p)))next.push(p);};
  for(const [i,a] of incoming.entries()){
    const b=incoming[(i+1)%incoming.length];
    const x=Math.abs(score(a))<1e-11?0:score(a),y=Math.abs(score(b))<1e-11?0:score(b);
    if(x>=0)add(a);
    if(x*y<0){
      const t=x/(x-y);
      add([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),a[2]+t*(b[2]-a[2])]);
    }
  }
  return next;
}

export function region(rates:Triple[],target:number){
  return rates.reduce((area,row)=>clip(area,p=>mean(p,row)-target),simplex);
}

/** For three regimes only, half the L1 distance equals the largest
 * absolute change to any one coordinate (the three changes sum to zero). */
export function neighborhood(center:Triple,shift:number) {
  checkMix(center,shift);
  if(shift===0)return [center];
  return axes.reduce((area,i)=>clip(clip(area,p=>p[i]-center[i]+shift),p=>center[i]+shift-p[i]),simplex);
}

/** Convert an arbitrary pointer position into an interior, integer mix
 * by projecting onto the simplex and apportioning the last two points. */
export function nearest(values:Triple):Triple {
  const sorted=[...values].sort((a,b)=>b-a);
  let offset=sorted[0]-100, sum=sorted[0];
  for(let i=1;i<3;i++){
    if(sorted[i]<=offset)break;
    sum+=sorted[i];offset=(sum-100)/(i+1);
  }
  const exact=values.map(n=>Math.max(0,n-offset));
  const out=exact.map(Math.floor) as Triple;
  const rest=100-out[0]-out[1]-out[2];
  const order=[...axes].sort((a,b)=>(exact[b]-out[b])-(exact[a]-out[a])||a-b);
  for(let i=0;i<rest;i++)out[order[i]]++;
  return out;
}
