import {fail} from "../format";
import {one,zero,type Q} from "../invariance/fraction";
import {Effort,validate,type Column,type Link,type Problem,type Result,type Sheet} from "./span";

// Independent proof checker. Rows are derivations of actual Taylor
// coefficients. Their span through depth d must contain all responses
// with at most d switches. Check both inclusions without running search.
type Pivot={v:Q[];depth:number};
function reduce(basis:(Pivot|undefined)[],v:Q[],depth:number,work:Effort){
  const row=v.slice();
  for(let j=row.length-1;j>=0;j--){
    if(!row[j].n)continue;
    const base=basis[j];
    if(!base||base.depth>depth)return {row,j};
    const k=row[j].over(base.v[j]);
    work.add(j+1);
    for(let i=0;i<=j;i++)row[i]=row[i].minus(k.times(base.v[i]));
  }
}
const reject=(why:string)=>fail("Invalid response proof. "+why);
export function checkLinks(p:Problem,proof:Link[][]){
  const {a,n}=validate(p),work=new Effort();
  const blocks=p.modes.map(m=>[
    ...m.left.map(row=>row.concat(m.right.map(()=>zero))),
    ...m.right.map(row=>m.left.map(()=>zero).concat(row))
  ]);
  const modes=p.modes.length;
  if(!Array.isArray(proof)||proof.length!==p.sources.length)reject("Cover every input.");
  const apply=(mode:number,v:Q[])=>{
    work.add(n*n);
    const y=v.map(()=>zero);
    for(let k=0;k<n;k++)if(v[k].n)
      for(let j=0;j<n;j++)y[j]=y[j].plus(blocks[mode][j][k].times(v[k]));
    return y;
  };
  const sheets=p.sources.map((source,h):Sheet=>{
    const links=proof[h];
    if(!Array.isArray(links)||links.length>n*modes)reject("Too many columns.");
    const spaces=p.modes.map(()=>Array<Pivot|undefined>(n));
    const rows:Column[]=[];
    const start=Array<Q>(n).fill(zero);
    start[source.left]=start[a+source.right]=one;
    const results:Result[]=p.readings.map(()=>({first:null,fixed:Array<number|null>(modes).fill(null)}));
    for(let i=0;i<links.length;i++){
      const link=links[i];
      if(!Array.isArray(link)||link.length!==2)reject("Expected a regime and predecessor.");
      const [mode,parent]=link;
      if(!Number.isInteger(mode)||mode<0||mode>=modes||!Number.isInteger(parent)||parent< -1||parent>=i)
        reject("Unknown regime or predecessor.");
      const prior=rows[parent];
      const edge=!!prior&&mode!==prior.mode;
      if(edge&&!p.modes[prior.mode].next.includes(mode))reject("Forbidden handoff.");
      const changes=(prior?.changes??0)+Number(edge);
      if(changes<(rows[i-1]?.changes??0))reject("Keep handoff counts in order.");
      const order=(prior?.order??0)+Number(!!prior&&!edge);
      const vector=parent===-1?start:edge?prior.vector:apply(mode,prior.vector);
      const add=reduce(spaces[mode],vector,changes,work)??reject("Dependent column.");
      spaces[mode][add.j]={v:add.row,depth:changes};
      rows.push({mode,parent,vector,changes,order});
      p.readings.forEach(({left,right},j)=>{
        if(!vector[left].minus(vector[a+right]).n)return;
        const cell=results[j];
        const seen=cell.first===null?undefined:rows[cell.first];
        if(!seen||(changes===seen.changes&&order<seen.order))cell.first=i;
        if(!changes&&cell.fixed[mode]===null)cell.fixed[mode]=i;
      });
    }
    for(let i=0;i<modes;i++)if(reduce(spaces[i],start,0,work))reject("Missing initial response.");
    for(const {mode,vector,changes} of rows){
      if(reduce(spaces[mode],apply(mode,vector),changes,work))reject("Missing derivative.");
      for(const j of p.modes[mode].next)
        if(reduce(spaces[j],vector,changes+1,work))reject("Missing successor.");
    }
    return {rows,links,results,ranks:spaces.map(s=>s.filter(Boolean).length)};
  });
  return {sheets,work:work.used};
}
