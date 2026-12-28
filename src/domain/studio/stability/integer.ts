import {fail} from "../format";

// Coefficients are in increasing powers. A primitive polynomial retains its
// sign. In particular a Sturm remainder must not be made monic by a sign flip.
export type Z=bigint[];
export const size=1n<<8192n;
export function checked(x:bigint){
  if(x<=-size||x>=size)fail("Rescale the feedback model. An exact integer exceeds 8,192 bits.");
  return x;
}
export function gcd(x:bigint,y:bigint){
  let a=x<0n?-x:x,b=y<0n?-y:y;
  while(b)[a,b]=[b,a%b];
  return a;
}
export function primitive(poly:Z){
  const v=poly.slice();
  while(v.length&&!v[v.length-1])v.pop();
  const g=v.reduce(gcd,0n);
  return g>1n?v.map(x=>x/g):v;
}
export class Budget{
  work=0;
  add(n:number){
    this.work+=n;
    if(this.work>12_000_000)fail("Stability work budget reached. Analyze a smaller component or remove the setting range.");
  }
}
export function times(a:Z,b:Z){
  if(!a.length||!b.length)return [];
  const t=Array<bigint>(a.length+b.length-1).fill(0n);
  for(let i=0;i<a.length;i++)for(let j=0;j<b.length;j++)t[i+j]=checked(t[i+j]+a[i]*b[j]);
  return t;
}

// Newton forward differences at integer arguments 0..degree. Multiplication
// by degree! avoids division, including for integer-valued polynomials.
export function interpolate(samples:Z){
  const a=[...samples],v=a.map(()=>0n);
  let scale=1n;
  for(let i=2;i<a.length;i++)scale*=BigInt(i);
  let basis=[1n];
  for(let j=0;j<v.length;j++){
    for(let i=0;i<basis.length;i++)v[i]=checked(v[i]+a[0]*basis[i]*scale);
    for(let i=1;i<a.length;i++)a[i-1]=a[i]-a[i-1];
    a.pop();
    if(!a.length)break;
    basis=times(basis,[-BigInt(j),1n]);
    scale/=BigInt(j+1);
  }
  return primitive(v);
}

export function evaluate(p:Z,n:bigint,d:bigint){
  let y=0n,m=1n;
  for(let i=p.length-1;i>=0;i--){y=y*n+m*p[i];m*=d;}
  return y;
}
function derivative(p:Z){return primitive(p.slice(1).map((v,i)=>v*BigInt(i+1)));}
function remainder(p:Z,q:Z){
  let a=p;
  const b=q[q.length-1],d=b<0n?-b:b;
  while(a.length>=q.length){
    const top=a[a.length-1]*(b<0n?-1n:1n);
    const off=a.length-q.length;
    a=primitive(a.map((x,i)=>checked(d*x-(i<off?0n:q[i-off]*top))));
  }
  return a;
}
// Divide out all repeated factors so that evaluating at a repeated root
// also gives the right-hand limiting variation. Keep only positive scalings.
function simple(p:Z){
  let a=p,b=derivative(p);
  while(b.length)[a,b]=[b,remainder(a,b)];
  if(a.length<=1)return p;
  const out=Array<bigint>(p.length-a.length+1).fill(0n);
  const rest=p.slice();
  const h=a[a.length-1];
  for(let k=out.length-1;k>=0;k--){
    const v=rest[k+a.length-1];
    if(v%h)fail("Could not reduce a repeated stability boundary.");
    out[k]=v/h;
    for(let i=0;i<a.length;i++)rest[k+i]=checked(rest[k+i]-out[k]*a[i]);
  }
  if(rest.some(Boolean))fail("Could not verify the stability boundary.");
  return primitive(out);
}
export function changes(signs:number[]){
  let previous=0,result=0;
  for(const x of signs)if(x){
    if(previous&&x!==previous)result++;
    previous=x;
  }
  return result;
}
export function sign(x:bigint){return x>0n?1:x<0n?-1:0;}
export type Root={lo:bigint;hi:bigint;d:bigint};
// All distinct real roots in [0,1]. Noncollapsed brackets are strict and
// disjoint. An unresolved cluster stops the calculation.
export function isolate(poly:Z,meter:Budget){
  if(poly.length<2)return [];
  const p=simple(poly);
  const seq=[p,derivative(p)];
  while(seq[seq.length-1].length>1){
    const q=remainder(seq[seq.length-2],seq[seq.length-1]);
    if(!q.length)fail("Repeated stability boundary after reduction.");
    seq.push(q.map(x=>-x));
  }
  const result:Root[]=[];
  const check=(n:bigint,d:bigint)=>{
    meter.add(p.length**2);
    const arrows=seq.map(q=>sign(evaluate(q,n,d)));
    return {v:changes(arrows),root:!arrows[0]};
  };
  const a=check(0n,1n),b=check(1n,1n);
  type End=ReturnType<typeof check>;
  function split(lo:bigint,d:bigint,l:End,r:End,depth:number){
    const count=l.v-r.v-Number(r.root);
    if(count===0)return;
    if(count<0||depth>100)fail("Cannot separate nearby feedback boundaries. Narrow the setting range.");
    if(count===1&&!l.root&&!r.root&&depth>=32&&lo>0n&&lo+1n<d){
      const candidate=-p[0],div=p[1];
      if(p.length===2)result.push({lo:div>0n?candidate:-candidate,hi:div>0n?candidate:-candidate,d:div>0n?div:-div});
      else result.push({lo,hi:lo+1n,d});
      return;
    }
    const left=lo*2n,den=d*2n,mid=left+1n;
    const x=check(mid,den);
    split(left,den,l,x,depth+1);
    if(x.root)result.push({lo:mid,hi:mid,d:den});
    split(mid,den,x,r,depth+1);
  }
  if(a.root)result.push({lo:0n,hi:0n,d:1n});
  split(0n,1n,a,b,0);
  if(b.root)result.push({lo:1n,hi:1n,d:1n});
  return result;
}
