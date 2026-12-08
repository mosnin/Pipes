import type { Interface } from "./ports";

/**
 * A system is an open dynamical system with a Moore readout (spec section 2):
 * a state, an initial state, an update from state and input to the next
 * state, and a readout from state alone to outputs. Because the readout never
 * sees the current input, any wiring of outputs back into inputs is a step to
 * take, not an equation to solve.
 *
 * States are opaque to everything but the system that owns them. They must
 * be plain data (no functions, no cycles) and must never be mutated in place:
 * `update` returns a new state.
 */

export type Value = number | boolean | string | { readonly [field: string]: Value };

/** Values on ports, by port name. */
export type Signals = Readonly<Record<string, Value>>;

export type System<State = unknown> = {
  readonly iface: Interface;
  readonly initial: State;
  update(state: State, inputs: Signals): State;
  readout(state: State): Signals;
  /**
   * Material held inside, for the conservation check (law L6). A system with
   * no material ports may leave it out, which counts as zero.
   */
  held?(state: State): number;
};

export type Run<State = unknown> = { states: State[]; outputs: Signals[] };

/**
 * Runs a system on an input sequence. `outputs[t]` is the readout of
 * `states[t]`; there is one more state and readout than there are inputs, so
 * the effect of the last input is visible.
 */
export function run<State>(system: System<State>, inputs: readonly Signals[]): Run<State> {
  const states: State[] = [system.initial];
  const outputs: Signals[] = [system.readout(system.initial)];
  let x = system.initial;
  for (const u of inputs) {
    x = system.update(x, u);
    states.push(x);
    outputs.push(system.readout(x));
  }
  return { states, outputs };
}
