import { flattenGraph, type Flat, type Library, type SgGraph } from "./recursion";

/**
 * The level-k view (spec section 4.2, R3): every node at depth k or less is
 * shown, and anything deeper is collapsed into its ancestor at depth k. It is
 * a flattening that stops at depth k, so its wiring is the true wiring seen
 * from that level.
 */
export function levelView(g: SgGraph, lib: Library, k: number): Flat {
  return flattenGraph(g, lib, { maxDepth: Math.max(1, Math.floor(k)) });
}

/** The visible box that a primitive belongs to in a view: the one whose path is the primitive's or an ancestor of it. */
export function ownerIn(view: Flat, primitivePath: string): string[] {
  return view.boxes.map((b) => b.path).filter((p) => p === primitivePath || primitivePath.startsWith(`${p}.`));
}
