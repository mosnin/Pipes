import { fail } from "../format";
import { faultBounds } from "./network";

export type Branch={variable:number;low:number;high:number};
// Avoid treating an extremely rare but attainable failure as impossible.
function weighted(low:number,high:number,q:number) {
  const result=(1-q)*low+q*high;
  if(result===0 && ((low>0 && q<1) || (high>0 && q>0)))
    fail("This probability is below numeric resolution. Check a narrower boundary.");
  return Math.min(1,result);
}
const terminals=():Branch[]=>[0,1].map(id=>({variable:Infinity,low:id,high:id}));

/** Two terminals and a unique table for a fixed variable order. Only ordered
 * AND and OR are needed. Reconverging paths test the same variable exactly
 * once, including repeated inputs of a threshold gate. */
export class Decisions {
  readonly nodes=terminals();
  private readonly unique=new Map<string,number>();
  private readonly pairs=new Map<string,number>();
  private remaining=faultBounds.work;

  spend() {
    if(--this.remaining<0) fail("Decision diagram work limit reached. Select a smaller failure boundary.");
  }
  private branch(variable:number,low:number,high:number) {
    if(low===high) return low;
    const key=variable+"/"+low+"/"+high;
    const old=this.unique.get(key);
    if(old!==undefined) return old;
    if(this.nodes.length>=faultBounds.vertices) fail("Too many decision nodes. Try one subsystem or reorder gate inputs.");
    this.unique.set(key,this.nodes.length);
    return this.nodes.push({variable,low,high})-1;
  }
  event(index:number) {return this.branch(index,0,1);}

  private combine(either:boolean,a:number,b:number):number {
    this.spend();
    if(a===b) return a;
    if(a>b) [a,b]=[b,a];
    if(!a) return either ? b : 0;
    if(a===1) return either ? 1 : b;
    const key=(either?"or":"and")+a+"/"+b;
    const old=this.pairs.get(key);
    if(old!==undefined) return old;
    const x=this.nodes[a],y=this.nodes[b],v=Math.min(x.variable,y.variable);
    const low=this.combine(either,x.variable===v?x.low:a,y.variable===v?y.low:b);
    const high=this.combine(either,x.variable===v?x.high:a,y.variable===v?y.high:b);
    const result=this.branch(v,low,high);
    this.pairs.set(key,result);
    return result;
  }

  /** At least k child outcomes. Omit unreachable states near both ends of
   * the recurrence. Even perfectly correlated votes have distinct meanings. */
  threshold(inputs:number[],k:number) {
    if(k<1 || k>inputs.length) fail("Check the failure threshold.");
    // Visit the last variables first, so a fresh leaf usually wraps the
    // existing suffix in a single node. Avoid constructing every prefix.
    const votes=[...inputs].sort((a,b)=>this.nodes[b].variable-this.nodes[a].variable);
    const ge=Array<number>(k+1).fill(0);
    ge[0]=1;
    for(let i=0;i<inputs.length;i++) {
      const left=Math.max(1,k-(inputs.length-1-i));
      const vote=this.nodes[votes[i]];
      for(let j=Math.min(k,i+1);j>=left;j--) {
        const distinctLeaf=vote.low===0 && vote.high===1 &&
          vote.variable<Math.min(this.nodes[ge[j-1]].variable,this.nodes[ge[j]].variable);
        ge[j]=distinctLeaf ? this.branch(vote.variable,ge[j],ge[j-1]) :
          this.combine(true,ge[j],this.combine(false,ge[j-1],votes[i]));
      }
    }
    return ge[k];
  }

  /** Variable elimination in reverse dependency order. Store success and
   * failure independently to preserve very small success probabilities. */
  evaluate(root:number,p:number[]) {
    const n=this.nodes.length, risk=new Float64Array(n), success=new Float64Array(n);
    risk[1]=success[0]=1;
    for(let i=2;i<n;i++) {
      const {variable:v,low,high}=this.nodes[i],q=p[v];
      risk[i]=weighted(risk[low],risk[high],q);
      success[i]=weighted(success[low],success[high],q);
    }
    // A second pass propagates reach probabilities. Sum the derivative
    // over all contexts in which a variable is tested (Birnbaum importance).
    const flow=new Float64Array(n), sensitivity=new Float64Array(p.length);
    flow[root]=1;
    for(let i=root;i>=2;i--) {
      const {variable:v,low,high}=this.nodes[i];
      flow[low]+=flow[i]*(1-p[v]);
      flow[high]+=flow[i]*p[v];
      sensitivity[v]+=flow[i]*Math.max(0,risk[high]-risk[low]);
    }
    return {risk,success:success[root],sensitivity};
  }

  /** Only nodes reachable from the requested output are needed for pricing. */
  evaluator(root:number) {
    const keep=new Set([root]);
    for(const id of keep) if(id>1) {
      const v=this.nodes[id]; keep.add(v.low); keep.add(v.high);
    }
    const ids=[...keep].filter(x=>x>1).sort((a,b)=>a-b);
    const cache=new Float64Array(this.nodes.length);
    cache[1]=1;
    return {size:ids.length,value:(p:number[])=>{
      for(const id of ids) {
        const {variable,low,high}=this.nodes[id],q=p[variable];
        cache[id]=weighted(cache[low],cache[high],q);
      }
      return cache[root];
    }};
  }

  /** Substitute known states. Observations concern basic causes, never
   * conditional probability given an arbitrary compound outcome. */
  restrict(root:number,fixed:Map<number,boolean>) {
    if(!fixed.size) return root;
    const seen=new Map<number,number>();
    const visit=(id:number):number=>{
      if(id<2) return id;
      const prior=seen.get(id);
      if(prior!==undefined) return prior;
      this.spend();
      const {variable,low,high}=this.nodes[id];
      const state=fixed.get(variable);
      const result=state===undefined ? this.branch(variable,visit(low),visit(high)) : visit(state?high:low);
      seen.set(id,result);
      return result;
    };
    return visit(root);
  }
}

/** A separate zero-suppressed diagram represents the FAMILY of minimal
 * sets. Terminal 0 means no sets, 1 means the set containing the empty set.
 * A skipped variable must be absent. Enumerating paths of a Boolean diagram
 * directly would include redundant failures. */
export class MinimalSets {
  private readonly family=terminals();
  private readonly unique=new Map<string,number>();
  private readonly known=new Map<number,number>();
  private readonly filtered=new Map<string,number>();
  private readonly polynomial=new Map<number,bigint[]>([[0,[]],[1,[1n]]]);
  private cells=0;
  constructor(private readonly diagram:Decisions) {}

  private node(variable:number,low:number,high:number) {
    if(!high) return low;
    const key=variable+"/"+low+"/"+high;
    const prior=this.unique.get(key);
    if(prior!==undefined) return prior;
    if(this.family.length>=faultBounds.vertices) fail("Cut-set diagram is too large. Choose a narrower boundary.");
    this.unique.set(key,this.family.length);
    return this.family.push({variable,low,high})-1;
  }

  /** Retain only sets that fail to trigger the supplied Boolean condition. */
  private exclude(family:number,test:number):number {
    if(!family || test===1) return 0;
    if(!test) return family;
    const key=family+"/"+test;
    const prior=this.filtered.get(key);
    if(prior!==undefined) return prior;
    this.diagram.spend();
    const n=this.family[family], v=this.diagram.nodes[test];
    let result:number;
    if(v.variable<n.variable) result=this.exclude(family,v.low);
    else if(v.variable===n.variable) result=this.node(n.variable,this.exclude(n.low,v.low),this.exclude(n.high,v.high));
    else result=this.node(n.variable,this.exclude(n.low,test),this.exclude(n.high,test));
    this.filtered.set(key,result);
    return result;
  }

  private minimal(id:number):number {
    if(id<2) return id;
    const old=this.known.get(id);
    if(old!==undefined) return old;
    this.diagram.spend();
    const {variable,low,high}=this.diagram.nodes[id];
    // Sets that already suffice on the low branch would contain an
    // unnecessary failure on the high branch. Monotonicity is essential.
    const next=this.node(variable,this.minimal(low),this.exclude(this.minimal(high),low));
    this.known.set(id,next);
    return next;
  }
  private counts(id:number):bigint[] {
    const old=this.polynomial.get(id);
    if(old) return old;
    const {low,high}=this.family[id];
    const left=this.counts(low), right=this.counts(high);
    const width=Math.max(left.length,right.length+1);
    this.cells+=width;
    if(this.cells>faultBounds.cutCells) fail("Too many distinct cut-set sizes. Reduce the failure boundary.");
    const result=Array.from({length:width},(_,i)=>(left[i]??0n)+(right[i-1]??0n));
    this.polynomial.set(id,result);
    return result;
  }
  /** Output order is size, then variable order. Skip whole families using
   * their exact counts. A large count is never converted to a JS number. */
  page(root:number,offset=0,limit:number=faultBounds.sample) {
    if(!Number.isSafeInteger(offset) || offset<0 || !Number.isSafeInteger(limit) || limit<1 || limit>64)
      fail("Choose a valid cut-set page.");
    const id=this.minimal(root), counts=this.counts(id), rows:number[][]=[];
    const total=counts.reduce((a,b)=>a+b,0n);
    let skip=BigInt(offset);
    const read=(ref:number,size:number,keys:number[]):void=>{
      if(rows.length>=limit) return;
      const count=this.counts(ref)[size]??0n;
      if(skip>=count) {skip-=count;return;}
      if(ref===1) {rows.push(keys);return;}
      const {variable,low,high}=this.family[ref];
      read(high,size-1,[...keys,variable]);
      read(low,size,keys);
    };
    for(let size=0;size<counts.length && rows.length<limit;size++) read(id,size,[]);
    const through=offset+rows.length;
    return {
      total:total.toString(),sizes:counts.flatMap((n,i)=>n?[{size:i,count:n.toString()}]:[]),
      smallest:counts.findIndex(x=>x>0n),nodes:this.family.length-2,rows,offset,
      next:BigInt(through)<total ? through : undefined
    };
  }
}
