import { sameInterface } from "./ports";
import type { Signals, System, Value } from "./system";
import { errorsOf, validateDiagram, type Diagram, type Source } from "./wiring";

/**
 * Fills a wiring diagram with systems (spec section 3.2). The composite's
 * state is the list of the boxes' states. A step reads every box's outputs
 * from its state first, then assembles each box's inputs through the wiring
 * from those outputs and the outer inputs, then updates every box. Because
 * readouts never depend on the current input, nothing has to be solved, and
 * the composite is again a system: a system of systems is a system.
 */

export class CompositionError extends Error {
  constructor(
    message: string,
    readonly codes: string[]
  ) {
    super(message);
  }
}

export function compose(d: Diagram, systems: readonly System[]): System<readonly unknown[]> {
  const errors = errorsOf(validateDiagram(d));
  if (errors.length) throw new CompositionError(errors.map((e) => e.message).join(" "), errors.map((e) => e.code));
  if (systems.length !== d.boxes.length) throw new CompositionError(`The diagram has ${d.boxes.length} boxes and ${systems.length} systems were given.`, ["box_mismatch"]);
  systems.forEach((s, k) => {
    if (!sameInterface(s.iface, d.boxes[k])) throw new CompositionError(`The system in box ${k} does not have the box's interface.`, ["box_mismatch"]);
  });

  const readAll = (x: readonly unknown[]) => systems.map((s, k) => s.readout(x[k]));
  const pick = (outs: Signals[], outer: Signals, s: Source): Value => ("outer" in s ? outer[s.outer] : outs[s.box][s.port]);

  return {
    iface: d.outer,
    initial: systems.map((s) => s.initial),
    readout(x) {
      const outs = readAll(x);
      return Object.fromEntries(d.outer.outputs.map((p) => [p.name, pick(outs, {}, d.outputs[p.name])]));
    },
    update(x, outer) {
      const outs = readAll(x);
      return systems.map((s, k) => s.update(x[k], Object.fromEntries(d.boxes[k].inputs.map((p) => [p.name, pick(outs, outer, d.inputs[k][p.name])]))));
    },
    held(x) {
      return systems.reduce((sum, s, k) => sum + (s.held ? s.held(x[k]) : 0), 0);
    }
  };
}
