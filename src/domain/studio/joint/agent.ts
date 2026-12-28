import { z } from "zod";
import { parse } from "@/domain/cloud/plan";
import type { Assembly } from "../assemble";
import { address, fail, jointSchema } from "../format";
import { plain } from "../invariance/record";
import { pinsSchema } from "./model";
import { id, pin } from "./record";
import { compare } from "./replay";
import { commands, projection, separation, study } from "./study";

const query = z.strictObject({
  show: z.enum(["summary", "controls", "limits", "conditions", "condition", "proof", "projection",
    "trace", "file", "allocation"]).default("summary"),
  design: jointSchema.optional(), pins: pinsSchema.optional(), expected: id.optional(),
  axes: z.tuple([address, address]).optional(), row: z.number().int().nonnegative().optional()
});

export async function inspectJoint(a: Assembly, input: unknown, offset = 0, limit = 6) {
  const { show, design, pins, expected, axes, row } = parse(query, input);
  if ((row !== undefined) !== ["condition", "trace"].includes(show)) fail("Use row only with condition or trace.");
  if (!!axes !== (show === "projection")) fail("Use two axes only with projection.");
  if (offset && ["summary", "condition", "file", "allocation"].includes(show)) fail("Page a list of results.");
  if (!expected && (row !== undefined || show === "allocation" || offset))
    fail("Pass expected from the reviewed joint summary.");
  const s = study(a, design, pins);
  const file = await pin(a, s);
  if (expected && file.expected !== expected) fail("The source, controls or pins changed. Review the summary again.");
  const { problem: p, start, answer, best } = s;
  const page = <T>(items: T[]) => {
    const end = offset + Math.min(16, limit);
    return { total: items.length, items: items.slice(offset, end), next: end < items.length ? end : null };
  };
  const at = (j: number) => p.rows[j] ?? fail("Select a row from this study.");
  const describe = (j: number) => ({
    row: j, ...at(j), conflict: separation(s,j), installed: start.margins[j], proposed: best?.margins[j]
  });
  const out = () => {
    switch (show) {
      case "summary": return {
        status: answer.status, source: file.source, controls: p.axes.length, rows: p.rows.length,
        proofTerms: answer.dual.length, corners: p.work.corners, euler: p.euler, step: p.step,
        currentCost: start.cost, failed: start.failures.length, first: start.failures[0],
        ...(answer.status === "optimal" ? { cost: answer.cost, binding: best!.binding.length,
          decimal: !!commands(s) } : { gap: answer.gap, conflict: answer.dual.slice(0, 4).map(t => t.row) }),
        scope: "Continuous rates under declared limits and independent errors. No actuation."
      };
      case "controls": return page(p.design.controls.map((control, i) => ({
        ...control, unit: p.axes[i].unit, pinned: p.pins[control.path], installed: p.original[i], proposed: best?.values[i]
      })));
      case "limits": return page(p.limits);
      case "conditions": return page(p.rows.map((r, i) => ({
        row: i, id: r.id, name: r.name, installed: start.margins[i], proposed: best?.margins[i]
      })));
      case "condition": return describe(row!);
      case "proof": return { status: answer.status, ...page(answer.dual.map(t => ({
        ...describe(t.row), multiplier: t.multiplier
      }))) };
      case "projection": {
        const poly = projection(s, axes!);
        return { axes, ...page(poly.ring.map(({u,v,allocation}, i) => ({u,v,allocation,edge:poly.faces[i]}))) };
      }
      case "trace": {
        const r = compare(a, s, at(row!).id);
        const { trace: before, ...current } = r.current, { trace: after, ...proposed } = r.proposed;
        return { goal: r.goal, duration: r.duration, unit: r.unit, current, proposed,
          ...page(before.map((value, i) => ({ time: r.duration * i / 192, current: value, proposed: after[i] }))) };
      }
      case "allocation": {
        const c = commands(s) ?? fail("No decimal allocation passed the exact recheck.");
        return { settings: c.settings, cost: c.result.cost, extra: c.extra };
      }
      case "file": return { file };
    }
  };
  return plain({ show, expected: file.expected, ...out(), external_action_authorized: false });
}
