import {fail} from "../format";
import {assignments,type Rules} from "./drivers";
import {empty,joinPair,joinTables,merge,type Table,type Budget} from "./fold";
import type {Branch} from "./plan";

type Slice={width:bigint;before:bigint;rows:Map<number,Table>;covered:number[];mask:number};
export type Route=(cases:number[])=>Table|undefined;
type Collect=(b:Branch,route:Route)=>void;
type Tally=[number,string,string,string,string];
type Census={path:string;before:string;removed:string;here:string;active:string[];slices:number};
export type Evidence={leaves:Tally[][];masks:[number,number][]};

/** Finite variable elimination along the installation tree. Each slice keeps
 * just the labels still needed by an installation outside the processed set.
 * No driver is an extra dimension in the public combination id. */
export function coupled(rules:Rules,root:Branch,budget:Budget,collect:Collect,visit:(b:Branch,t:Table)=>void){
  const census:Census[]=[];
  const evidence:Evidence={leaves:[],masks:[]};
  let stored=0,peak=0,comparisons=0,matched=0;
  function slice(width:bigint,covered:number[],before:bigint):Slice{
    let mask=0;
    for(const [i,n] of covered.entries()){
      if(n>rules.axes[i].size)fail("Repeated condition member.");
      if(n&&n<rules.axes[i].size)mask|=7<<(3*i);
    }
    return {width,covered,before,mask,rows:new Map()};
  }
  function slot(m:Slice,tag:number,add?:Table){
    const key=tag&m.mask;
    const old=m.rows.get(key);
    if(old){
      if(add)merge(old,add,budget);
      return old;
    }
    if(m.rows.size>=4096||++stored>32000)
      fail("Too many shared states cross a system boundary. Pin a condition or group its members together.");
    const row=add??empty(m.width);
    m.rows.set(key,row);
    peak=Math.max(peak,m.rows.size);
    return row;
  }
  function leaf(b:Branch,paths:string[]){
    const {totals,code}=assignments(paths,rules);
    const m=slice(b.total,totals,0n);
    collect(b,cases=>{
      ++m.before;
      const label=code(cases);
      return label<0?undefined:slot(m,label);
    });
    evidence.leaves.push([...m.rows.entries()].map(([key,r])=>[
      key,String(r.all.n),String(r.unknown.n),String(r.local.n),String(r.usable.n)
    ]));
    return m;
  }
  function pair(a:Slice,b:Slice,amount:number[]|undefined,exclusive:boolean[]){
    const shared=a.mask&b.mask;
    const m=slice(a.width*b.width,a.covered.map((n,i)=>n+b.covered[i]),a.before*b.before);
    evidence.masks.push([shared,m.mask]);
    // A keyed index avoids scanning the full cartesian product when most
    // cross-system assignments disagree. Even rejected or failed rows count.
    const byKey=new Map<number,[number,Table][]>();
    for(const entry of b.rows){
      const key=entry[0]&shared;
      const bucket=byKey.get(key);
      if(bucket)bucket.push(entry);
      else byKey.set(key,[entry]);
    }
    comparisons+=a.rows.size*b.rows.size;
    for(const [x,l] of a.rows)for(const [y,r] of byKey.get(x&shared)??[]){
      if(++matched>200000)fail("Too many paired condition states. Narrow the shared conditions.");
      slot(m,x|y,joinPair(l,r,amount,exclusive,budget));
    }
    return m;
  }
  function total(m:Slice){
    if(m.rows.size===1)return m.rows.values().next().value!;
    const t=empty(m.width);
    for(const row of m.rows.values())merge(t,row,budget);
    return t;
  }
  function walk(b:Branch):{m:Slice;t:Table}{
    let m:Slice,available:bigint;
    if(!b.children.length){
      m=leaf(b,b.paths!);
      available=m.before;
    }else{
      const children=b.children.map(walk);
      available=children.reduce((n,v)=>n*v.t.all.n,1n);
      m=children[0].m;
      // A one-child enclosure still contributes its own reservation. Do
      // not mutate the child's table, which may be repriced after this fold.
      if(children.length===1){
        const parent=slice(m.width,m.covered,m.before);
        for(const [k,v] of m.rows)slot(parent,k,joinTables([v],b.amount,b.exclusive,budget));
        m=parent;
      }
      for(let i=1;i<children.length;i++)
        m=pair(m,children[i].m,i===children.length-1?b.amount:undefined,b.exclusive);
    }
    const t=total(m);
    if(t.width!==b.total||t.all.n>available||available>m.before)fail("The condition counts disagree.");
    const active=rules.axes.filter((_,i)=>m.mask&(7<<(3*i))).map(v=>v.id);
    census.push({path:b.path,before:String(m.before),removed:String(m.before-t.all.n),here:String(available-t.all.n),
      active,slices:m.rows.size});
    visit(b,t);
    return {m,t};
  }
  const {m,t}=walk(root);
  if(m.mask||m.covered.some((n,i)=>n!==rules.axes[i].size))fail("A shared condition did not close at the root.");
  return {table:t,coupling:{before:String(m.before),removed:String(m.before-t.all.n),peak,comparisons,matched,census,evidence}};
}
