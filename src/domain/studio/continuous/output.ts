import {ceiling,lowerDiv,unit,type Band} from "./algebra";
import {decimal,type Q} from "../invariance/fraction";
import type {Target} from "./model";

export type Side="low"|"high";
export type Bounds={lo?:Q;hi?:Q};
export type Verdict="safe"|"violation"|"inconclusive";
export const limits=({lo,hi}:Target):Bounds=>({
  lo:lo===undefined?undefined:decimal(lo),hi:hi===undefined?undefined:decimal(hi)
});
export function conflicts({lo,hi}:Bounds,low:bigint,high:bigint):Side[]{
  const sides:Side[]=[];
  if(lo&&low*lo.d<lo.n*unit)sides.push("low");
  if(hi&&high*hi.d>hi.n*unit)sides.push("high");
  return sides;
}

function digits(x:bigint,places:number){
  const s=(x<0n?-x:x).toString().padStart(places+1,"0");
  const frac=s.slice(-places).replace(/0+$/,"");
  return (x<0n?"-":"")+s.slice(0,-places)+(frac?"."+frac:"");
}
// Exact dyadic support limits, including the comparison evidence. Outer
// chart envelopes use shorter strings rounded only away from the subject.
const scale=10n**18n;
const fine=5n**128n;
export const exact=(x:bigint)=>digits(x*fine,128);
export const down=(x:bigint)=>digits(lowerDiv(x*scale,unit),18);
export const up=(x:bigint)=>digits(ceiling(x*scale,unit),18);
export const display=([lo,hi]:Band)=>({low:down(lo),high:up(hi)});

// Input decimals, clock multiples and interval midpoints are all finite
// decimal fractions. Keep them exact in driver instructions.
export function finite(x:Q){
  if(x.d===1n)return String(x.n);
  let d=x.d,places=0;
  while(d%10n===0n){d/=10n;places++;}
  while(d%2n===0n){d/=2n;places++;}
  while(d%5n===0n){d/=5n;places++;}
  if(d!==1n)throw new Error("Expected a terminating decimal.");
  return digits(x.n*10n**BigInt(places)/x.d,places);
}
export function verdict(all:Verdict[]):Verdict{
  return all.includes("violation")?"violation":all.includes("inconclusive")?"inconclusive":"safe";
}
