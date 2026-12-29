# Choose connections between nested components

[Open Cooling yard](https://docs.admetos.si/pipes/lab#/studio?example=yard&view=wiring) or open **Structure → Wiring** in a system with child components.

A cooling controller has a power output and a temperature input. It can read one rack and cool another. Wiring answers three different questions.

* Which whole assignments satisfy the port and sharing rules?
* Which tested designs keep the assembled system within its limits?
* Which connections and load cases distinguish those designs?

## Reproduce the cooling study

The yard installs a rack definition three times and a controller definition three times. Each rack contains a separate instance of a thermal mass. The stock is stored heat. Its derivative is IT power less cooling power. Temperature rise is heat divided by 1 kWh/K. An ideal controller rejects heat at its conductance times its sensor reading, clipped at zero. The reservoir is ideal. There is no pumping, capacity or transport model. This example cannot specify a physical installation.

| Rack | Nominal power | One-at-a-time stress | Chosen output | Sensor for that controller |
| --- | ---: | ---: | --- | --- |
| North | 35 kW | 42 kW | two.power | north.rise |
| East | 14 kW | 24 kW | three.power | east.rise |
| West | 9 kW | 14 kW | one.power | west.rise |

The three conductances in loop order are 1.5, 4.5 and 2.5 kW/K. Use the default three-hour horizon and fourth-order Runge–Kutta steps of 0.05 and 0.025 hour. Four measurements constrain each rack and the hottest rack to 10 K rise. The original open model reaches 126 K under the north stress.

Each sensor signal and each cooling command can be assigned to one input. There are 3! × 3! = 36 legal layouts. The study compares the original and all 36 layouts on nominal and three single-rack stresses at both step sizes. That gives 296 simulations. The readings are sampled at the grid times.

| Rank | Observation |
| ---: | --- |
| 22 | Passes all 32 checks. The largest rise is 9.5946904 K under the east stress. Each rack closes a six-step balancing loop. |
| 14 | Meets nominal limits. The east stress exposes a 15.822 K rise. Its loop signs alone cannot distinguish this loss. |
| 20 | Two sensor changes join east and west in a twelve-step reinforcing loop. The worst rise is 70.903 K. |

In **Links**, choose an input to trace its source. In **Matrix**, inspect a cell. The cell counts *complete assignments* that include the link. A compatible cell can have zero support when another input needs its only output. Switch to **Show passing** for counts among tested successes. A colored cell marks the selected assignment. Zero passes on a partial run leaves other ranks unresolved.

In **Loops**, choose a path to see internal variables and crossing signals. Fabric1 follows a flow's effect on stored quantity, including negative outflow effects. For each new signal, breadth-first search finds a shortest return on the flattened causal graph. Rotations of a circuit appear once. Ties flag other shortest paths. An open input here means a signal with no return path in this graph. Longer paths can coexist. A sign can be declared, follow a material balance or come from perturbing an equation at sampled nominal states. It can be unknown or vary under load. Check [stability](stability.md) independently.

In **Why**, the smallest set of extra locks for #22 has four members. There are nine such sets. One locks two.power → north.cool, three.power → east.cool, west.rise → one.sensor and north.rise → two.sensor. The remaining two links follow. **Test with these locks** runs a new study with one layout at rank zero. In the original study, the single east stress catches all 35 observed misses. It makes a good early regression test. Keep the other loads for new designs.

## Define another problem

1. Under **Configure** choose the occurrence whose children expose the desired signals. Input and output paths are relative to that occurrence. A change copies any shared definitions along its containment path. Other installations keep their original definition.
2. Choose up to twelve distinct outputs and twelve distinct open inputs. An input must bind to a configurable constant with units. Parent sockets, internal equations, instance settings and existing connections are protected. Choose one port per internal value on each side. The search matches units without implicit scaling. Material ports and conversions require explicit modeling.
3. A source can serve at most one selected input unless marked **Share**. This limit only concerns the selected inputs. The search leaves unrelated consumers in place. Select a cell to force, exclude or release a choice. If no full assignment exists, the matrix identifies a smallest group of inputs with too few reachable outputs. Resolve the physical or organizational constraint before enabling sharing.
4. Add up to five load cases. Each has 1–16 settings with absolute paths. Each starts independently from the declared model. Loads cannot override a chosen input. Set at least one measurable limit. Without a tested requirement a layout cannot pass.
5. Select a measurement to minimize its maximum or maximize its minimum over the cases and both grids. Among passes, ties resolve by rank. Other layouts are ordered by status, flags, objective and rank. A miss includes failed limits, timing, resource overruns, negative protected stocks or simulation warnings. Assembly and integration errors yield invalid layouts.
6. Choose up to 128 layouts per run. A blank start spreads trials across the rank space. A zero-based start takes a contiguous interval. The work limit can shorten a run. Use the returned next rank for the following batch. With a one-layout spread sample the selected rank is zero.
7. **Export** includes the model. Inspect it for sensitive content before sharing. **Open** validates and repeats the study before offering to replace the local draft. **Review draft** repeats the exact study and checks its identity. **Apply to draft** changes the selected occurrence. Use **Save version** to keep the resulting system in the signed-in workspace. The public sample stays in the tab.

## Use the agent interface

Install [synthesize-wiring](../../src/skills/synthesize-wiring/SKILL.md). Grant `systems:read` and `inspect_assembly` to an analyst. Start with this call.

```json
{"source":"yard","view":"structure","structure":{"wiring":{}}}
```

Request `show: "ports"` with an optional scope to discover direction, port, unit and block reason. Request `show: "readings"` without a scope to discover the global measurement indices. Use offset and limit outside structure to page results. The eight compact views below refer to one exact study. Send the original request and the returned `expected` together.

| Show | Additional input | Meaning |
| --- | --- | --- |
| rows | none | Rank, status, flag count, worst score, limiting load |
| choices | none | Input index, output index, both relative paths, constraint and legal support |
| links | rank | Output to input pairs in target order |
| tests | rank | Per-load checks on the original and half step grids |
| explain | rank | Smallest extra locks, case cover and nearest observed opposite result |
| circuits | rank | Loop index, sign, step count, input indices, ties and delay flag |
| steps | rank and loop | Internal source and destination, polarity, material and delay |
| preview | rank | Recomputed checked ID and proposed assignment for a pass |

A sample assignment for one worker follows. All indices start at zero. Use `broadcast` for source indices, `lock` and `exclude` for [input, output] pairs. Each request defines its own ranks. Changing the order, locks or sharing requires a fresh search.

```json
{
  "source": "yard",
  "view": "structure",
  "structure": {
    "wiring": {
      "request": {
        "scope": "",
        "sources": ["north.rise", "east.rise", "west.rise", "one.power", "two.power", "three.power"],
        "targets": ["north.cool", "east.cool", "west.cool", "one.sensor", "two.sensor", "three.sensor"],
        "loads": [{"north.load":42}, {"east.load":24}, {"west.load":14}],
        "objective": {"reading":3, "direction":"min"},
        "start": 18,
        "limit": 9
      }
    }
  }
}
```

For four workers, use starts 0, 9, 18 and 27 with the same limit. Check source and all search parameters other than start and limit. Reject gaps and overlaps before declaring complete coverage. Rank #22 belongs to the third batch. Keep its exact request and expected to reproduce its preview. A summary includes the best tested pass on its page. A partial result cannot establish a global optimum alone.

Saving requires a separate `systems:design` grant and `save_assembly` tool access. On the original source, provide `patch.wiring` with request, rank, expected and checked. If the summary used defaults, omit request throughout. Saving rechecks both the study and proposed version before writing a child draft. IDs identify content. They grant no authority to act, actuate hardware or deploy.

For this build discovery uses 433 tokens for the analyst tool alone and 647 for both tools with o200k_base. The example summary uses 190, the first circuit overview 155 and the first page of steps for loop 1 uses 177. Counts use compact JSON and exclude envelopes, arguments, prompts and reasoning.

## Verify the method

The [matching kernel](../../src/domain/studio/wiring/space.ts) counts suffixes by consumed one-use outputs, then propagates prefix counts to find support for each cell. A legal rank selects a path through those counts without enumerating previous layouts. Even the largest count 12¹² fits exactly in a JavaScript safe integer. Distinct copies and ordered ports remain distinct. A legal assignment may still close a forbidden algebraic loop. The compiler and simulator test that separately.

[Why](../../src/domain/studio/wiring/explain.ts) looks for the fewest locks that remove every alternative. An unlocked input can take a spare or shared source, or it can displace another unlocked input. If no spare is reachable and the remaining displacement graph has no cycle, every input is forced. The case cover is a separate finite hitting-set problem over the observed misses. It excludes invalid and unchecked candidates. A nearest alternative uses the fewest changed inputs among tested rivals, with the current ranking as a tie breaker. A joint change cannot identify a causal effect for one wire alone.

Download **Lean proof** from Why or a blocked matrix. Run `lean -DwarningAsError=true Wiring.lean` in Lean 4.37.1. The export contains [the general results](../../kernels/structure/Wiring.lean) and only bounded integers for a concrete instance. For a selected layout it checks the assignment is legal and any legal assignment respecting those additional locks must be identical. For a blocked table it checks the shortage excludes every legal assignment. It assumes the supplied finite table. It does not verify extraction, numerical results, lock minimality, loop signs or physical validity.

Run `python3 -B scripts/verify-wiring.py` from the repository root with project dependencies installed. The independent enumerator checks 4,096 problems including all 512 binary 3×3 tables without sharing. It verifies support, ranks, minimum locks and shortest shortages. The cooling replay checks 80,808 samples across 296 runs against independent equations. Self-sensing racks additionally admit an analytic trajectory with rise equal to load times (1 − exp(−gain × time)) divided by gain for unit thermal capacity. This comparison covers 28,392 samples.

The separation between a connection diagram and component behavior follows [Vagner, Spivak and Lerman](https://arxiv.org/abs/1408.1598). [Spivak on wiring diagrams](https://arxiv.org/abs/1305.0297) motivates typed interfaces. [Schultz, Spivak and Vasil](https://arxiv.org/abs/1609.08086) treat systems over time. These references guide the design. Fabric1 implements a finite signal search with discrete checks.
