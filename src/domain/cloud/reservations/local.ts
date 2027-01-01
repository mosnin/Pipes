import {decide,retained,type Game} from "@/domain/studio/schedules/authority";
import {gameOf,type TurnTable} from "../turns";
import {invalid} from "../plan";

export type Offer={ reserve:number[]; orders:number[] };
export type Cell = { id:string; table:TurnTable };
export type Allocation = {id:string; amounts:number[]; first:number; last:number; keep:number};

export function lanes(game:Game,order:number) {
  const path=[...game.fixed];
  for(;path.length<game.slots;order=Math.floor(order/game.width)) path.push(order%game.width);
  return path;
}

/** Maxima are simultaneous across independently acting cells at a given
 * slot. The maxima of two different slots need not share an order. */
export function requirements(table:TurnTable,amounts:number[]) {
  const game=gameOf(table);
  const available=retained(decide(game,table.control)).sort((a,b)=>a-b);
  if(!available.length || game.width!==amounts.length) invalid("Supply a demand for each stream in a viable policy.");
  const uses=game.outcomes.map((_,i)=>lanes(game,i).map(lane=>amounts[lane]));
  function offer(orders:number[]):Offer {
    const reserve=Array.from({length:game.slots},(_,t)=>Math.max(...orders.map(i=>uses[i][t])));
    return {reserve,orders};
  }
  return {game,uses,offer,base:offer(available)};
}

/** A viable restriction has a greatest demand at each local turn.
 * Every fixed and outside turn must retain its full demand. Enumerating
 * the distinct attainable levels on owned turns thus covers every such
 * restriction (at most 64 vectors). For each vector keep the greatest
 * language closed under all outside requests, then tighten the bound.
 * Replacing a smaller language by this one cannot hurt any neighbour. */
export function cellOffers(cell:Cell,row:Allocation) {
  const {game,uses,offer,base}=requirements(cell.table,row.amounts);
  if(row.keep>base.orders.length) invalid("The minimum order count exceeds the current policy.");
  const choices=cell.table.control.map(t=>[...new Set(base.orders.map(i=>uses[i][t-1]))].sort((x,y)=>x-y));
  const seen=new Set<string>();
  const offers:Offer[]=[];
  const bound=[...base.reserve];
  function next(k:number) {
    if(k<choices.length) {
      for(const amount of choices[k]) {
        bound[cell.table.control[k]-1]=amount;
        next(k+1);
      }
      return;
    }
    const outcomes=game.outcomes.map((s,i)=>s==="pass" && uses[i].some((v,t)=>v>bound[t])?"fail":s);
    const root=decide({...game,outcomes},cell.table.control);
    if(root.kept<row.keep)return;
    const orders=retained(root).sort((a,b)=>a-b);
    const signature=orders.join("/");
    if(!seen.has(signature)){
      seen.add(signature);offers.push(offer(orders));
    }
  }
  next(0);
  offers.sort((a,b)=>b.orders.length-a.orders.length);
  return {id:cell.id,base,offers};
}
