import { z } from "zod";
import { assemble, type Assembly } from "../assemble";
import { change, here, isolate } from "../composition";
import { address, fail, identifier, join } from "../format";
import { releaseId } from "../release";
import { indexSchema } from "./compare";
import { handles } from "./model";
import { derive } from "./partition";

const ref=z.string().regex(/^fs_[a-f0-9]{64}$/);
export const shareEdit=z.strictObject({
  path:z.union([address,z.literal("")]).default(""),stock:identifier,
  members:z.array(address).max(128),opening:z.number().optional(),
  create:z.string().trim().min(1).max(120).optional(),fallback:z.literal(true).optional()
});
export const splitEdit=z.strictObject({stock:address,index:indexSchema,source:ref,expected:ref});
export type ShareEdit=z.input<typeof shareEdit>;

/** Replace one installed group. Copy the path before editing any repeated
 * definition. Naming a new stock is explicit so a typo cannot create one. */
export function applySharing(a:Assembly,input:unknown):Assembly{
  const parsed=shareEdit.safeParse(input);
  if(!parsed.success)fail(parsed.error.issues[0]?.message??"Check the stock and paired ports.");
  const {stock,path,members,opening,create,fallback}=parsed.data;
  const scope=here(a,path), key=join(path,stock);
  const name=scope.definition.parts.find(p=>p.id===stock);
  if(create&&name)fail("This identifier is already in use.");
  if(!create&&name?.kind!=="stock")fail("Select a parent stock or explicitly name a new one.");
  if(new Set(members).size!==members.length)fail("Select each inlet once.");
  const alias=a.sharing?.members.get(key);
  if(alias&&opening!==undefined&&!fallback)fail("This is a fallback. Edit the opening at "+alias.owner+" or specify fallback explicitly.");
  if(!alias&&fallback)fail("This stock already has a physical opening.");
  const offered=new Map(handles(a,scope).map(h=>[h.inlet,h]));
  const children=members.map(id=>offered.get(id)??fail("Missing an inlet and outlet pair for "+id+"."));
  if(create&&(!children.length||opening===undefined))fail("Choose an opening value and at least one child for the new stock.");
  const nonNegative=children.some(c=>c.nonNegative)||name?.kind==="stock"&&name.nonNegative;
  if(nonNegative&&opening!==undefined&&opening<0)fail("Choose a nonnegative opening.");
  const copy=path?assemble(isolate(a,path)):a;
  return assemble(change(copy.book,here(copy,path).definition.id,d=>{
    if(create){
      d.parts.push({id:stock,name:create,kind:"stock",initial:String(opening),unit:children[0].unit,nonNegative:!!nonNegative});
      if(d.order)d.order.push(stock);
    }else if(opening!==undefined){
      const current=d.parts.find(p=>p.id===stock);
      if(current?.kind!=="stock")fail("Choose an existing stock.");
      current.initial=String(opening);
    }
    const list=d.sharedStocks??[];
    const index=list.findIndex(g=>g.stock===stock);
    if(!members.length){
      if(index>=0)list.splice(index,1);
      else if(opening===undefined)fail("No shared inlets to disconnect.");
    }else if(index>=0)list[index]={stock,members};
    else list.push({stock,members});
    if(list.length)d.sharedStocks=list;
    else delete d.sharedStocks;
  }));
}

export async function applySplit(a:Assembly,input:unknown){
  const request=splitEdit.safeParse(input);
  if(!request.success)fail("Provide stock, index, source and expected model IDs from a comparison.");
  const {stock,index,source,expected}=request.data;
  if(source!==await releaseId(a.book))fail("The source changed. Compare again.");
  const {candidate}=derive(a,stock,index);
  if(expected!==await releaseId(candidate.book))fail("The proposed design changed. Compare again.");
  return candidate;
}
