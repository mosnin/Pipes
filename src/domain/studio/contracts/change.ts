import {z} from "zod";
import {assemble,type Assembly} from "../assemble";
import {portContract,identifier,fail} from "../format";
import {releaseId} from "../release";
import {certify,type Proof} from "./proof";
import {append,follow,type Track} from "./refine";

export const stamp=z.string().regex(/^pc_[0-9a-f]{64}$/);
const source=z.string().regex(/^fs_[0-9a-f]{64}$/);
export const proposalEdit=z.strictObject({expected:stamp,proposal:z.string().regex(/^p[1-9][0-9]?$/)});
export const manualEdit=z.strictObject({source,definitions:z.record(identifier,portContract)});
export const refineEdit=z.strictObject({expected:stamp,refine:z.number().int().min(1).max(16)});
export const contractEdit=z.union([proposalEdit,manualEdit,refineEdit]);
export type Edit=z.infer<typeof contractEdit>;

/** A prospective revision is constructed separately. No change to
 * equations, wiring, permissions or execution is part of this operation. */
export async function preview(a:Assembly,input:unknown):Promise<{next:Assembly;proof:Proof;track?:Track}>{
  const read=contractEdit.safeParse(input);
  if(!read.success)return fail("Use a source with replacement port contracts, or a checked proposal and its expected result.");
  const edit=read.data;
  if("expected" in edit){
    const original=await certify(a);
    if(original.expected!==edit.expected)fail("The contract evidence changed. Start a fresh review.");
    if("refine" in edit)return follow(a,original,edit.refine);
    const chosen=original.proposals.find(p=>p.id===edit.proposal)??fail("Choose a listed proposal.");
    const next=append(a,chosen);
    const proof=await certify(next);
    if(!proof.direct)fail("The proposal did not preserve local obligations. Check every installation.");
    return {next,proof};
  }
  const book=structuredClone(a.book);
  {
    if(await releaseId(a.book)!==edit.source)fail("A different source was supplied. Reload the original version.");
    const keys=Object.keys(edit.definitions);
    if(!keys.length||keys.length>64)fail("Change one to 64 definitions in a contract review.");
    for(const id of keys){
      const d=book.definitions.find(d=>d.id===id)??fail("Unknown definition "+id+".");
      d.portContract=edit.definitions[id];
    }
  }
  const next=assemble(book);
  const proof=await certify(next);
  return {next,proof};
}
