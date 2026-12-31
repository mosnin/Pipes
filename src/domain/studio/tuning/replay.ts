import type {Assembly} from "../assemble";
import {fail} from "../format";
import {releaseId} from "../release";
import {tune,type Tuning} from "./search";

export const reportBytes=6*1024*1024;

export function exportReview(r:Tuning){
  return JSON.stringify(r);
}

/** Recompute from the current book. Imported findings and proposed
 * settings never become the source of a draft, even on a match. */
export async function recheck(a:Assembly,source:string){
  if(source.length>reportBytes||new TextEncoder().encode(source).length>reportBytes)
    fail("Choose a tuning review up to 6 MiB.");
  let supplied;
  try{supplied=JSON.parse(source);}
  catch{fail("Choose an exported design tuning review.");}
  if(!supplied||!["fabric1.tuning.v1","fabric1.tuning.v2"].includes(supplied.edition)||typeof supplied.expected!=="string"||
    !/^ftn_[0-9a-f]{64}$/.test(supplied.expected))fail("Choose an exported design tuning review.");
  if(supplied.source!==await releaseId(a.book))fail("Open the same system revision as this review.");
  const fresh=await tune(a,supplied.request);
  // Accept the original compact export and indented exports. Preserve
  // field order, numeric literals and uniqueness even for nested objects.
  const raw=source.trim();
  if(supplied.expected!==fresh.report.expected||
    (raw!==exportReview(fresh.report)&&raw!==JSON.stringify(fresh.report,null,2)))
    fail("The review does not match a fresh search. Check the original file and system.");
  return fresh;
}
