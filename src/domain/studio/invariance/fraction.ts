import {fail} from "../format";

// Parsed constants mean their shortest round-tripping decimal strings.
// Fractions stay exact through comparisons and serialization. Chart coordinates
// use approximations only after the verdict has been fixed.
const cap=1n<<896n;
function gcd(x:bigint,y:bigint){
  let a=x<0n?-x:x;
  let b=y<0n?-y:y;
  while(b){const t=a%b;a=b;b=t;}
  return a;
}
export class Q{
  readonly n:bigint;
  readonly d:bigint;
  constructor(n:bigint,d=1n){
    if(d===0n)fail("A calculation in the operating limits divides by zero.");
    if(!n){this.n=0n;this.d=1n;return;}
    const g=d===1n?1n:(d<0n?-1n:1n)*gcd(n,d);
    this.n=n/g;this.d=d/g;
    if(this.n>=cap||this.n<=-cap||this.d>=cap)fail("Rescale the model. A fraction exceeds 896 bits.");
  }
  neg(){return this.n?new Q(-this.n,this.d):zero;}
  plus(x:Q){return !this.n?x:!x.n?this:new Q(this.n*x.d+this.d*x.n,this.d*x.d);}
  minus(x:Q){return this.plus(x.neg());}
  times(x:Q){return !this.n||!x.n?zero:new Q(this.n*x.n,this.d*x.d);}
  over(x:Q){return new Q(this.n*x.d,this.d*x.n);}
  cmp(x:Q){const v=this.n*x.d-this.d*x.n;return v<0n?-1:v===0n?0:1;}
  approx(){return Number(this.n)/Number(this.d);}
  toString(){return String(this.n)+(this.d===1n?"":"/"+this.d);}
  toJSON(){return this.toString();}
}
export const zero=new Q(0n),one=new Q(1n);
export function decimal(num:number){
  if(!Number.isFinite(num))fail("Use finite decimal limits.");
  if(Number.isSafeInteger(num))return new Q(BigInt(num));
  const [base,exp]=String(num).split("e");
  const [i,f=""]=base.split(".");
  const n=BigInt(i+f);
  const k=f.length-Number(exp??0);
  return k>=0?new Q(n,10n**BigInt(k)):new Q(n*10n**BigInt(-k));
}
