/** Pr(X >= k) for a binomial X. Only used left of k/n, so the terms
 * in the upper tail decrease. Starting at k avoids huge binomial coefficients. */
function tail(n:number,k:number,p:number,logCoefficient:number) {
  let term=Math.exp(logCoefficient+k*Math.log(p)+(n-k)*Math.log1p(-p));
  let sum=term;
  for(let i=k;i<n && term>0;i++){
    term*=(n-i)/(i+1)*p/(1-p);
    sum+=term;
  }
  return sum;
}

/** One-sided Clopper-Pearson lower limit. Allocate 5% across all
 * policy, path and environment cells before looking at the trials.
 * Bonferroni does not require independence between paired cells. It does
 * require the binomial sampling model within each cell. Round down. */
export function simultaneousLower(n:number,k:number,cells:number,comparisons=1) {
  if(!Number.isInteger(n)||n<1||n>512||!Number.isInteger(k)||k<0||k>n||
     !Number.isInteger(cells)||cells<1||cells>192||!Number.isInteger(comparisons)||comparisons<1||comparisons>64)throw new RangeError("Invalid study counts.");
  if(!k)return 0;
  // Fixed allocation across the batch, including all reserved retests.
  const alpha=.05/(comparisons*cells);
  let a=0,b=k/n;
  if(k===n)a=Math.pow(alpha,1/n);
  else{
    let logCoefficient=0;
    for(let i=1;i<=Math.min(k,n-k);i++)logCoefficient+=Math.log((n+1-i)/i);
    for(let i=0;i<52;i++){
      const mid=(a+b)/2;
      if(tail(n,k,mid,logCoefficient)<=alpha)a=mid;
      else b=mid;
    }
  }
  return Math.max(0,Math.floor((a-1e-12)*1e6)/1e6);
}
