import { fail } from "../format";
import { zero } from "./flow";

// Any finite positive binary64 sample is an integer times a power of two.
// Keep one exponent for the full time expansion. No rounding in the solver.
const bits=new DataView(new ArrayBuffer(8));
const mask=(BigInt(1)<<BigInt(52))-BigInt(1);
export function decompose(v:number){
  if(!(v>0)||!Number.isFinite(v))fail("Use only finite, nonnegative volumes in the tracing graph.");
  bits.setFloat64(0,v);
  const k=bits.getUint32(0)>>>20&2047;
  const fraction=bits.getBigUint64(0)&mask;
  return {n:k===0?fraction:fraction+(BigInt(1)<<BigInt(52)),e:k===0?-1074:k-1075};
}

export function amount(n:bigint,exponent:number){
  if(n===zero)return 0;
  const sign=n<zero?-1:1,x=n<zero?-n:n;
  const shift=Math.max(0,x.toString(2).length-53);
  const power=BigInt(shift);
  let k=x>>power;
  if(shift){
    const mid=BigInt(1)<<(power-BigInt(1)),rem=x-(k<<power);
    if(rem>mid||rem===mid&&(k&BigInt(1))!==zero)k+=BigInt(1);
  }
  const v=Number(k)*2**(exponent+shift);
  if(!Number.isFinite(v))fail("A tracing total is larger than the reporting range. Change units or shorten the interval.");
  return sign*v;
}
