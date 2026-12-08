import { sameInterface, type Interface } from "./ports";
import type { Behaviour, SgGraph, SgNode } from "./recursion";

/**
 * Templates: self-similarity without self-containment (spec section 4.2). A
 * template is one shape used at many levels, each use its own node. Its body
 * may instantiate the template again, but only at a strictly smaller depth
 * (`minus` at least 1), and at depth zero it is its base behaviour, so every
 * instance unrolls into a finite tree: an L-system with a depth bound.
 */

export type Template = {
  id: string;
  name: string;
  iface: Interface;
  /** What an instance is at depth zero. */
  base: Behaviour;
  /** What an instance at depth d > 0 expands into. Self instances in it use `minus`. */
  body: SgGraph;
};

export type TemplateProblem = { code: "template_interface" | "template_depth" | "template_unknown"; message: string };

/** Checks a template's own shape: its body fits its interface and every self use descends. */
export function templateProblems(t: Template, known: ReadonlySet<string>): TemplateProblem[] {
  const out: TemplateProblem[] = [];
  if (!sameInterface(t.body.outer, t.iface)) out.push({ code: "template_interface", message: `Template ${t.name}'s body does not have the template's interface.` });
  const walk = (g: SgGraph) => {
    for (const n of g.nodes) {
      if ("instance" in n) {
        const ref = n.instance;
        if (ref.template === t.id) {
          if (!("minus" in ref) || !Number.isInteger(ref.minus) || ref.minus < 1) out.push({ code: "template_depth", message: `Template ${t.name} uses itself in ${n.id} without lowering its depth; write minus: 1 or more.` });
        } else if (!known.has(ref.template)) out.push({ code: "template_unknown", message: `${n.id} uses template ${ref.template}, which does not exist.` });
        else if ("minus" in ref) out.push({ code: "template_depth", message: `${n.id} lowers the depth of another template; give it an absolute depth.` });
      }
      if ("expansion" in n) walk(n.expansion);
    }
  };
  walk(t.body);
  return out;
}

/** Resolves the self instances of `t`'s body at depth `d`, so every instance in the result is absolute. */
function resolveBody(t: Template, d: number): SgGraph {
  const fix = (g: SgGraph): SgGraph => ({
    ...g,
    nodes: g.nodes.map((n): SgNode => {
      if ("instance" in n && "minus" in n.instance) return { ...n, instance: { template: t.id, depth: Math.max(0, d - n.instance.minus) } };
      if ("expansion" in n) return { ...n, expansion: fix(n.expansion) };
      return n;
    })
  });
  return fix(t.body);
}

/**
 * What an instance of `t` at depth `d` is: its base behaviour at zero, its
 * body (with self uses one level down or more) above. Results are cached per
 * template and depth, so a deep tree shares its subtrees instead of copying.
 */
export function createInstantiator(templates: Readonly<Record<string, Template>>) {
  const cache = new Map<string, { behaviour: Behaviour } | { graph: SgGraph }>();
  return (template: string, depth: number): { behaviour: Behaviour } | { graph: SgGraph } | null => {
    const t = templates[template];
    if (!t) return null;
    const d = Math.max(0, Math.floor(depth));
    const key = `${template}@${d}`;
    let hit = cache.get(key);
    if (!hit) {
      hit = d === 0 ? { behaviour: t.base } : { graph: resolveBody(t, d) };
      cache.set(key, hit);
    }
    return hit;
  };
}
