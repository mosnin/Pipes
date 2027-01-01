import {fail} from "../../format";

// Coordinates are Bernstein coefficients on a single review interval.
// Degree elevation is a stochastic matrix. Each row conditions on the
// number of artificial uniform points lying to the left of the argument.
const choose:number[][]=[[1]];
for(let n=1;n<=160;n++){
  const a=[1];
  for(let j=1;j<n;j++)a.push(choose[n-1][j-1]+choose[n-1][j]);
  a.push(1);choose.push(a);
}
const binomial=(n:number,j:number)=>j<0||j>n?0:choose[n][j];
const rows=(n:number,m:number)=>Array.from({length:n},()=>new Float64Array(m));

export function elevation(d:number,D:number){
  const a=rows(D+1,d+1);
  for(let i=0;i<=D;i++)for(let j=0;j<=d;j++)
    a[i][j]=binomial(d,j)*binomial(D-d,i-j)/binomial(D,i);
  return a;
}
export function basis(n:number,x:number){
  const v=new Float64Array(n+1);
  for(let k=0;k<=n;k++)v[k]=binomial(n,k)*x**k*(1-x)**(n-k);
  return v;
}
export function evaluate(coeff:ArrayLike<number>,x:number){
  if(x<=0)return coeff[0];
  if(x>=1)return coeff[coeff.length-1];
  const values=basis(coeff.length-1,x);
  let answer=0;
  for(let i=0;i<values.length;i++)answer+=values[i]*coeff[i];
  return answer;
}

// Interpolate at Lobatto points, then check the result in the original
// degree. We use the measured residual after monotonicity and range edits,
// never an assumed interpolation accuracy.
export function projection(d:number,D:number){
  const a=rows(d+1,d+D+2);
  for(let i=0;i<=d;i++){
    const x=(1-Math.cos(Math.PI*i/d))/2;
    a[i].set(basis(d,x));a[i].set(basis(D,x),d+1);
  }
  for(let k=0;k<=d;k++){
    let im=k;
    for(let i=k+1;i<=d;i++)if(Math.abs(a[i][k])>Math.abs(a[im][k]))im=i;
    [a[k],a[im]]=[a[im],a[k]];
    const pivot=a[k][k];
    if(!(Math.abs(pivot)>1e-12))fail("Reduce the curve degree.");
    for(let j=k;j<a[k].length;j++)a[k][j]/=pivot;
    for(let i=0;i<=d;i++)if(i!==k){
      const value=a[i][k];
      for(let j=k;j<a[i].length;j++)a[i][j]-=value*a[k][j];
    }
  }
  return a.map(row=>row.slice(d+1));
}

function elevate(matrix:Float64Array[],advance:Float64Array[]){
  const out=rows(advance.length,matrix[0].length);
  for(let r=0;r<advance.length;r++)for(let j=0;j<matrix.length;j++){
    const u=advance[r][j];
    if(u)for(let i=0;i<out[r].length;i++)out[r][i]+=u*matrix[j][i];
  }
  return out;
}

// For k ticks and m down spacings let X=U_(m), with endpoints 0,1.
// On 0<=y<1, the matrix maps f to E[f(y-X) 1{X<=y}].
// Merge the k ordered points with d independent points. Conditional on
// l of k+d before y, exactly a are original and b=l-a are new. Count
// the words with i new points strictly between the mth original and y.
// The choice of i gives the coefficient of f. Every weight is positive.
function shift(d:number,k:number,m:number,pad:Float64Array[],id:Float64Array[]){
  if(m===0)return id;
  if(m>k)return rows(id.length,d+1);
  const w=rows(k+d+1,d+1),den=binomial(k+d,k);
  for(let l=m;l<=k+d;l++){
    for(let a=Math.max(m,l-d);a<=Math.min(l,k);a++){
      const b=l-a,after=binomial(k+d-l,k-a)/den;
      for(let i=0;i<=b;i++)
        w[l][i]+=binomial(m-1+b-i,m-1)*binomial(a-m+i,i)*after;
    }
  }
  return elevate(w,pad);
}

type Mixture={low:Float64Array;high:Float64Array;above:Float64Array};
export function shifts(d:number,K:number,prob:Float64Array){
  const D=d+K,id=elevation(d,D);
  const all:Mixture[][]=[];
  let deviation=0;
  for(let k=0;k<=K;k++){
    const pad=elevation(d+k,D);
    const side=Array.from({length:k+2},(_,m)=>shift(d,k,m,pad,id));
    const items:Mixture[]=[];
    for(let m=0;m<=k+1;m++){
      const low=new Float64Array((d+1)*(D+1)),high=low.slice();
      const above=new Float64Array(D+1);
      for(let r=0;r<=D;r++){
        let sum=0;
        for(let i=0;i<=d;i++){
          const index=r*(d+1)+i;
          const a=side[m][r][i],b=side[k+1-m][D-r][d-i];
          low[index]=a*prob[k];high[index]=b*prob[k];
          above[r]+=high[index];
          sum+=a+b;
        }
        deviation=Math.max(deviation,Math.abs(1-sum));
      }
      items.push({low,high,above});
    }
    all.push(items);
  }
  if(!(deviation<1e-10))fail("The conditional spacing weights disagree.");
  return {all,deviation,up:id,reduce:projection(d,D),D};
}
export type Shifts=ReturnType<typeof shifts>;
