import {z} from "zod";
import {parse} from "@/domain/cloud/plan";
import type {Assembly} from "../assemble";
import {reservationEngine} from "../capacity";
import {fail} from "../format";
import {releaseId} from "../release";
import {certify, requestSchema} from "./record";
import {paths, type Point} from "./solve";

const schema = z.strictObject({
  show: z.enum(["catalog", "summary", "copies", "lines", "witness", "missing", "parts", "proof", "ledger"]).default("summary"),
  request: requestSchema.optional(),
  expected: z.string().regex(/^fa_[0-9a-f]{64}$/).optional()
});
const base = {draft_only: true, external_action_authorized: false};
function point(r: Point | null) {
  if (!r) return null;
  const {contributors, ...values} = r;
  return {...values, contributors: contributors.length};
}
function page<T>(items: T[], offset: number, limit: number) {
  const rows = items.slice(offset, offset+limit);
  const next = offset+rows.length;
  return {total: items.length, items: rows, ...(next < items.length ? {next} : {})};
}

export async function inspect(a: Assembly, input: unknown, offset = 0, limit = 6) {
  const {show, request, expected} = parse(schema, input);
  if (show === "catalog") {
    if (request || expected) fail("Discover available resources before choosing a request.");
    const groups = new Map<string,{definition:string; path:string; installed:number}>();
    for (const {definition, path} of a.scopes.values()) {
      const entry = groups.get(definition.id) ?? {definition: definition.id, path, installed: 0};
      entry.installed++;
      groups.set(definition.id,entry);
    }
    return {...base, source: await releaseId(a.book),
      pools: (a.book.pools ?? []).map(p => [p.id, p.limit, p.unit]),
      ...page([...groups.values()], offset, Math.min(4,limit))};
  }
  if (!request) return fail("Supply the resource request or use catalog.");
  if (show !== "summary" && !expected) fail("Pass expected from the allowance summary.");
  if (show === "summary" && offset) fail("Request the summary without a page offset.");
  const receipt = await certify(a,request);
  if (expected && expected !== receipt.expected) fail("The allowance study changed.");
  const {source, plan, result: r} = receipt;
  const identity = {...base, source, expected: receipt.expected};
  if (show === "summary") return {...identity, state: r.state,
    definition: plan.definition, limit: plan.limit, unit: plan.unit,
    engine: reservationEngine().engine, change: request.change, copies: r.targets.length,
    missing: r.missing.length, lines: r.terms.length, maximum: r.maximum,
    accepted: point(r.accepted), rejected: point(r.rejected), probe: point(r.probe)};
  if (show === "proof" || show === "ledger") {
    if (offset) fail("Request the allowance proof without an offset.");
    const {proofSummary} = await import("./proof");
    return {...identity, ...await proofSummary(receipt, show==="ledger")};
  }
  if (show === "lines") return {...identity, ...page(r.terms,offset,limit)};
  if (show === "parts") return {...identity, ...page(plan.parts,offset,limit)};
  const names = paths(plan.parts);
  const ids = show === "missing" ? r.missing : show === "copies" ? r.targets : r.rejected?.contributors ?? [];
  const {items,...counts} = page(ids,offset,Math.min(limit,4));
  return {...identity,...counts,items: items.map(index => {
    const {own,selected} = plan.parts[index];
    return {index, path: names[index], fixed: own, selected};
  })};
}
