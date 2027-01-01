import {fail} from "../format";
import {Q,one,zero} from "../invariance/fraction";

export type Matrix=Q[][];
export const abs=(x:Q)=>x.n<0n?x.neg():x;
export const max=(x:Q,y:Q)=>x.cmp(y)>0?x:y;
export const min=(x:Q,y:Q)=>x.cmp(y)<0?x:y;
export const compare=(a:Matrix)=>a.map((r,i)=>r.map((v,j)=>i===j?v:abs(v)));
export const negate=(a:Matrix)=>a.map(r=>r.map(v=>v.neg()));
export const unit=(i:number,j:number)=>i===j?one:zero;
export const dot=(row:Q[],x:Q[])=>row.reduce((sum,v,i)=>v.n&&x[i].n?sum.plus(v.times(x[i])):sum,zero);
export const product=(a:Matrix,x:Q[])=>a.map(row=>dot(row,x));
export const same=(x:Q[],y:Q[])=>x.length===y.length&&x.every((q,i)=>q.cmp(y[i])===0);
export const equal=(a:Matrix,b:Matrix)=>a.length===b.length&&a.every((row,i)=>same(row,b[i]));

export function checkInverse(m:Matrix,g:Matrix,positive:boolean){
  const n=m.length;
  if(g.length!==n||g.some(row=>row.length!==n||positive&&row.some(x=>x.n<0n)))
    fail("The comparison inverse has the wrong shape or sign.");
  for(let j=0;j<n;j++){
    const col=g.map(row=>row[j]);
    for(let i=0;i<n;i++)if(dot(m[i],col).cmp(unit(i,j)))fail("Could not verify the feedback inverse.");
  }
}

/** Eliminate -M without permutations. For a Z-matrix the remaining
 * off-diagonals stay nonpositive until a failed pivot. The failed column,
 * lifted back through earlier rows, then yields v ≥ 0 with Mv ≥ 0.
 * Independently verify either result against the original matrix. */
export function invert(matrix:Matrix,positive=true){
  const m=negate(matrix);
  const a=m.map(row=>row.slice());
  const g=m.map((row,i)=>row.map((_,j)=>unit(i,j)));
  const pivots:Q[]=[];
  for(let k=0;k<a.length;k++){
    const d=a[k][k];
    pivots.push(d);
    if(d.n<=0n){
      if(!positive)fail("The signed inverse failed its pivot check.");
      const state=a.map((row,i)=>i<k?row[k].neg():unit(i,k));
      const rate=product(matrix,state);
      if(state[k].cmp(one)||state.some(v=>v.n<0n)||rate.some(v=>v.n<0n))
        fail("Could not verify the nondecay direction.");
      return {kind:"obstruction" as const,pivots,state,rate,index:k};
    }
    for(let j=0;j<m.length;j++){
      if(a[k][j].n)a[k][j]=a[k][j].over(d);
      if(g[k][j].n)g[k][j]=g[k][j].over(d);
    }
    for(let i=0;i<m.length;i++)if(i!==k&&a[i][k].n){
      const c=a[i][k];
      for(let j=0;j<m.length;j++){
        if(a[k][j].n)a[i][j]=a[i][j].minus(c.times(a[k][j]));
        if(g[k][j].n)g[i][j]=g[i][j].minus(c.times(g[k][j]));
      }
    }
  }
  checkInverse(m,g,positive);
  return {kind:"inverse" as const,pivots,g};
}

/** Signs that make the signed network similar to its comparison
 * matrix. A contradiction leaves only a comparison obstruction. */
export function orient(a:Matrix){
  const sign=Array<number>(a.length).fill(0);
  for(let start=0;start<a.length;start++)if(!sign[start]){
    sign[start]=1;
    const open=[start];
    while(open.length){
      const i=open.pop()!;
      for(let j=0;j<a.length;j++){
        if(i===j)continue;
        for(const edge of [a[i][j],a[j][i]])if(edge.n){
          const need=edge.n>0n?sign[i]:-sign[i];
          if(sign[j]&&sign[j]!==need)return;
          if(!sign[j]){sign[j]=need;open.push(j);}
        }
      }
    }
  }
  return sign;
}

export function resolve(matrix:Matrix){
  const m=compare(matrix),signs=orient(matrix);
  const q=invert(m);
  if(q.kind==="obstruction")return {...q,signs};
  let signed:Matrix;
  if(signs){
    signed=q.g.map((row,i)=>row.map((v,j)=>signs[i]===signs[j]?v:v.neg()));
    checkInverse(negate(matrix),signed,false);
  }else{
    const raw=invert(matrix,false);
    if(raw.kind!=="inverse")fail("Missing signed inverse.");
    signed=raw.g;
  }
  const scale=q.g.map(row=>row.reduce((sum,v)=>sum.plus(v),zero));
  if(scale.some(v=>v.n<=0n)||product(m,scale).some(x=>x.cmp(one.neg())))
    fail("Could not certify contraction in the weighted norm.");
  if(signed.some((r,i)=>r.some((v,j)=>abs(v).cmp(q.g[i][j])>0)))
    fail("The signed response exceeds its comparison envelope.");
  const decay=one.over(scale.reduce(max));
  return {...q,signs,signed,scale,decay};
}
export type Response=Extract<ReturnType<typeof resolve>,{kind:"inverse"}>;
