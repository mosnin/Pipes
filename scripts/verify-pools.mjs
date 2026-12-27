// Exhaustive finite checks. Does not use the policy solver to build
// the reference witnesses. Run from the Fabric1 repository root.
import {createJiti} from "jiti";
import {isDeepStrictEqual} from "node:util";
import {resolve} from "node:path";
import assert from "node:assert/strict";
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {solvePool,materialize,score,witness}=load("@/domain/cloud/reservations/solve");
const {cellOffers}=load("@/domain/cloud/reservations/local");

const seq=n=>Array.from({length:n},(_,i)=>i);
function cell(id,width,slots,control,outcomes,fixed=[]) {
  return {id,table:{slots,fixed,control,outcomes,start:0,cadence:2,unit:"s",
    lanes:seq(width).map(i=>({batch:1,source:"stream"+i}))}};
}
const row=(x,amounts=[4,2],first=1,last=first,keep=1)=>({id:x.id,amounts,first,last,keep});
const area=(cells,capacity=14)=>({unit:"units",capacity,cells});
const lanes=(t,i)=>t.fixed.concat(i.toString(t.lanes.length).padStart(t.slots-t.fixed.length,"0").split("").reverse().map(Number).slice(0,t.slots-t.fixed.length));

// Enumerate every nonempty subset of known good orders, not only
// maximal policies. At each external turn, every reachable history
// must support all possible next requests.
let subsets=0;
function sets({table:t},r) {
  const width=t.lanes.length;
  const legal=seq(t.outcomes.length).filter(i=>t.outcomes[i]==="pass"&&(!t.allow||t.allow.includes(i)));
  const paths=t.outcomes.map((_,i)=>lanes(t,i));
  const choices=[];
  assert(legal.length<=12);
  subset:for(let mask=1;mask<2**legal.length;mask++){
    const orders=legal.filter((_,i)=>mask&(1<<i));subsets++;
    if(orders.length<r.keep)continue;
    const pathsFor=orders.map(i=>paths[i]);
    for(let k=t.fixed.length;k<t.slots;k++){
      if(t.control.includes(k+1))continue;
      const requests=new Map();
      for(const path of pathsFor){
        const prefix=path.slice(0,k).join("");
        if(!requests.has(prefix))requests.set(prefix,new Set());
        requests.get(prefix).add(path[k]);
      }
      for(const set of requests.values())if(set.size!==width)continue subset;
    }
    const reserve=seq(t.slots).map(k=>Math.max(...pathsFor.map(p=>r.amounts[p[k]])));
    choices.push({orders,reserve});
  }
  return choices;
}

const le=(a,b)=>a.every((x,i)=>x<=b[i]);
function checkLocal(c,r,choices) {
  const {offers}=cellOffers(c,r);
  for(const candidate of offers)assert(choices.some(o=>isDeepStrictEqual(o,candidate)));
  for(const o of choices)assert(offers.some(c=>le(c.reserve,o.reserve)&&o.orders.every(i=>c.orders.includes(i))));
}
const dominates=(a,b)=>a.end<=b.end&&a.peak<=b.peak&&BigInt(a.orders)>=BigInt(b.orders);
const signature=ps=>ps.map(p=>[p.peak,p.end,p.orders].join("/")).sort();
let combinations=0,studies=0,totalOrders=0;
function brute(cells,spec){
  const rows=cells.map((c,i)=>sets(c,spec.cells[i]));
  const frontier=[];
  function rec(i,load,count){
    if(i===cells.length){
      combinations++;totalOrders+=count;
      const p={peak:Math.max(...load),end:load.length,orders:String(count)};
      if(frontier.some(q=>dominates(q,p)))return;
      for(let n=frontier.length-1;n>=0;n--)if(dominates(p,frontier[n]))frontier.splice(n,1);
      frontier.push(p);return;
    }
    const {first,last}=spec.cells[i];
    for(let t=first;t<=last;t++)for(const option of rows[i]){
      const next=load.slice();
      while(next.length<t-1+option.reserve.length)next.push(0);
      option.reserve.forEach((v,j)=>{next[t-1+j]+=v;});
      rec(i+1,next,count*option.orders.length);
    }
  }
  rec(0,[],1);
  const r=solvePool(cells,spec);
  assert.notEqual(r.status,"incomplete");studies++;
  assert.deepEqual(signature(r.points.map(score)),signature(frontier));
  assert.equal(r.status==="fits",frontier.some(q=>q.peak<=spec.capacity));
  for(const p of r.points){
    const book=materialize(r,p);
    for(const [i,amount] of book.load.entries()){
      const witnesses=witness(cells,book,i+1);
      assert.equal(amount,witnesses.reduce((n,c)=>n+c.amount,0));
      for(const w of witnesses){
        const k=cells.findIndex(c=>c.id===w.id);
        assert(book.rows[k].orders.includes(w.order));
        assert.equal(lanes(cells[k].table,w.order)[w.turn-1],w.lane);
        assert.equal(spec.cells[k].amounts[w.lane],w.amount);
      }
    }
  }
  return r.points.map(score);
}

let tables=0,viable=0;
const cases=[];
for(const [width,depth,radix] of [[2,2,3],[2,3,2],[3,2,2],[4,1,3]]) {
  for(const i of seq(radix**(width**depth)))for(const flag of seq(2**depth)){
    const outcomes=seq(width**depth).map(j=>["pass","fail","unknown"][Math.floor(i/(radix**j))%radix]);
    const control=seq(depth).filter(j=>flag&(1<<j)).map(j=>j+2);
    const c=cell("sample",width,depth+1,control,outcomes,[i%width]);
    const spec=row(c,seq(width).map(j=>(j+i)%width));
    const choices=sets(c,spec);
    tables++;
    if(choices.length){
      viable++;checkLocal(c,spec,choices);
      if(choices.length<=16)cases.push({c,spec,n:Math.max(...choices.map(c=>c.orders.length))});
    }
  }
}
let seed=12345678;
const pick=n=>(seed=(Math.imul(1664525,seed)+1013904223)>>>0)%n;
for(let test=0;test<1500;test++){
  const records=seq(2+pick(2)).map(k=>{
    const {c,spec,n}=cases[pick(cases.length)];
    const id="cell"+k,first=1+pick(4);
    return {cell:{...c,id},spec:{...spec,id,first,last:first+pick(3),keep:1+pick(n),
      amounts:spec.amounts.map(()=>pick(9))}};
  });
  brute(records.map(r=>r.cell),area(records.map(r=>r.spec),pick(23)));
}
const presses=seq(4).map(i=>cell("press"+i,2,4,[2,3],
  seq(16).map(n=>n.toString(2).padStart(4,"0").includes("00")?"fail":"pass")));
const press=last=>brute(presses,area(presses.map((p,i)=>i<2?row(p):row(p,[4,2],2,last))));
const rigid=press(2),flexible=press(3);
const fleet=seq(16).map(i=>cell("worker"+i,2,6,[1,2,3,4,5,6],Array(64).fill("pass")));
const large=solvePool(fleet,area(fleet.map(c=>row(c,[1,1])),16));
assert.equal(large.points[0].count,64n**16n);
console.log(JSON.stringify({scope:"Synthetic orders and declared per-slot demand only.",tables,viable,subsets,studies,
  combinations,totalOrders,rigid,flexible,large:score(large.points[0])},null,2));
