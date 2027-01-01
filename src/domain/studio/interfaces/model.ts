import { z } from "zod";
import { assemble, type Assembly } from "../assemble";
import { extract, here } from "../composition";
import { address, fail } from "../format";
import { explore, type Exploration } from "../states";
import { compare, witness, type Product, type Witness } from "./compare";
import { machine, type Machine, type Visibility } from "./machine";
import { extractProof, verifyProof } from "./proof";

const location = z.union([z.literal(""), address]);
export const settings = z.strictObject({
  reference: location, candidate: location,
  relation: z.enum(["service", "peer"]).default("service"),
  visibility: z.enum(["boundary", "expanded"]).default("boundary")
});
export type Query = z.input<typeof settings>;
export type Request = z.output<typeof settings>;
export type Side = { name: string; scope: string; graph: Exploration; machine: Machine };
export type Report = {
  request: Request; result: Product; before: Side; after: Side; example?: Witness;
};
export function occurrences(a: Assembly) {
  const included = new Set<string>();
  for (const scope of [...a.scopes.values()].reverse()) {
    if (scope.definition.protocol?.states.length || [...scope.children.values()].some((s) => included.has(s.path))) {
      included.add(scope.path);
    }
  }
  return [...a.scopes.values()].filter((s) => included.has(s.path))
    .map(({ path, name, definition }) => ({ path, name, definition: definition.id }));
}
export function inspectSide(a: Assembly, path: string, visibility: Visibility): Side {
  const name = here(a,path).name;
  const local = path ? assemble(extract(a, path)) : a;
  if (!local.network) fail(name + " has no state protocol. Choose a position with events.");
  const graph = explore(local);
  return { name, scope: path, graph, machine: machine(graph, visibility) };
}
export function checkSides(before: Side, after: Side, request: Request): Report {
  const result = compare(before.machine, after.machine, request.relation);
  const proof = extractProof(result);
  if (proof && !verifyProof(before.machine, after.machine, request.relation, proof)) {
    fail("The second checker could not verify this comparison.");
  }
  return { request, result, before, after, example: witness(before.machine, after.machine, result) };
}
export function assess(a: Assembly, input: Query, candidate: Assembly = a) {
  const request = settings.parse(input);
  const before = inspectSide(a,request.reference,request.visibility);
  const after = inspectSide(candidate,request.candidate,request.visibility);
  return checkSides(before, after, request);
}
