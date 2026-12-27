import {sha256Hex} from "../runs/version";

export type Options=readonly (readonly [lane:number,kept:number])[];
export function retainMost(options:Options){
  return options.reduce((a,c)=>c[1]>a[1]||c[1]===a[1]&&c[0]<a[0]?c:a)[0];
}

/** A reproducible decision reference. A match checks arithmetic and
 * binding to a claim. It says nothing about the identity of the caller. */
export async function retentionReceipt(ticket:string,prefix:string,choices:Options){
  const lane=retainMost(choices);
  const evidence="retain."+await sha256Hex(JSON.stringify(["fabric1.retain.v1",ticket,prefix,choices,lane]));
  return {ticket,lane,evidence};
}
