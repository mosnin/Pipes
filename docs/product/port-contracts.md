# Port contracts for nested systems

Can a team justify a parent limit using just the promises of its suppliers? Open [Twin powertrain](https://docs.admetos.si/pipes/lab#/studio?example=powertrain&view=contracts) to check one limit. Open [Bus power limits](https://docs.admetos.si/pipes/lab#/studio?example=conservation&view=contracts) to follow a gap through three levels automatically.

A contract belongs to a reusable definition. Each use of that definition gets its own obligations, including its wiring, settings and nested copies. Design changes apply to the shared definition. A proof at one installation cannot justify changing all the others by itself.

## Get oriented

Open a saved or sample system in System studio. Choose Structure and then Port contracts. The tree lists occurrences and how many checks passed at that level. On a small screen use System to move between occurrences. Choose Ports to read the equations that connect its inputs to the root and its outputs to the local inputs. Choose All checks to filter by name, scope, status or check ID. Select a row to see the evidence.

For a limit of the form weighted sum ≤ bound, margin equals bound minus the largest possible sum. A negative margin indicates a failure at the specified level. A lower limit of 80 kW on the sum is represented as an upper limit of −80 kW on its negative. The bars share an axis including zero. The vertical mark is the limit. Read exact fractions from the evidence or the downloaded file when a long label is rounded.

| Calculation | What it optimizes over | Interpretation |
| --- | --- | --- |
| Port contracts | Admitted local inputs and the joint relations promised by the children | What another team can conclude from the interfaces |
| Local equations | All admitted local inputs with the actual component equations substituted | What the definition can deliver in isolation with this copy’s calibration |
| Installed system | Admitted root inputs with the entire chain of bindings and equations | What the complete assembly can actually reach within this model |

Support lists the tight constraints and nonnegative weights that prove a maximum. At maximum shows a feasible assignment that attains it. The two checks together establish the value. A constant objective may need no supporting rows. Two different limits may attain their maxima at different inputs.

| Result | What to do |
| --- | --- |
| Outside limits | Inspect the equations, units, wiring and assumptions at the displayed assignment. Investigate before revising a requirement. |
| Local failure | Check the intended operating range. The current installation shields the component from an input that is permitted by its own contract. |
| Contract gap | Inspect the output relationship lost at an interface. Recheck the model after strengthening that relationship. |
| Held | Check the failed prerequisite first. Downstream evidence cannot use that promise. |
| Verified | All input and output checks hold in the modeled domain. Physical validation and change approval are separate. |

## Work through the powertrain

Each drive sends 4/5 of its incoming power to a gearbox. The gearbox delivers 19/20 of that amount as shaft power. The remaining power appears as heat. The composite equations are shaft = 19/25 × supply and heat = 6/25 × supply.

The drive initially promises separate upper limits of 80% for the shaft and 25% for heat. At the public boundary the pair can account for 21/20 × 120 = 126 kW. A supporting calculation uses the shared supply constraint with weight 21/20 and each of the two output promises on each drive with weight one. The equations reach 120 kW. With inputs of 100 and 20 kW, replacing the two loose output estimates with their equations removes 5 and 1 kW respectively.

1. Open Power balance. Inspect the maximum, support and the gap contributions. Choose North drive to inspect its equations and compare the other installation.
2. Return to the root and choose Try rule. The new relationship heat + shaft − supply ≤ 0 applies to both copies. The parent maximum falls to 120 kW. Two new checks bring the total to 55.
3. Discard preview. Choose Test gearbox to change the south gearbox heat estimate from 5% to 15%. Power balance can now reach 128 kW at inputs of 20 and 100 kW. Six checks fail in the installed model, and seven are held. A stronger promise cannot fix the equations.
4. Discard the test. In Edit contracts try changing the parent bound to 126. This accepts the original public maximum by relaxing the requirement. It is a different decision from tightening the drive promises. Check the intent of the change before applying it.

## Follow gaps automatically

In Bus power limits, the bus must supply at least 80 kW and no more than 120 kW. Choose Refine rules under the gap explanation. Eight is the default step limit. The deterministic search rechecks the entire model after each accepted rule. A gap may move deeper or persist at a tied maximum. Progress is measured by the final obligations and the evidence for each step.

| Step | Changed definition | Signed maximum before and after | Checks passed |
| --- | --- | --- | --- |
| Start | None | Two gaps | 52/54 |
| 1 | Drive | 126 to 120 kW | 55/56 |
| 2 | Drive | 0 to −80 kW | 56/58 |
| 3 | Motor | 100 to 80 kW | 58/60 |
| 4 | Gearbox | 80 to 0 kW | 62/62 |

Each step appends one inequality on the selected definition. It must hold for every installed copy over its full local domain. Input limits, equations and wiring stay fixed. Each old check is matched by scope, affected part, role and clause ID because display IDs can move. The engine rechecks installed and local maxima, verifies that no prior support bound got worse and keeps earlier passes intact.

Expand a step and replay through that point. A prefix of two steps proves the parent limits but leaves two open promises in the drives. Continue to the configured limit or discard the preview. Use in model updates the draft. Use Save version separately when ready. No external execution or publication follows.

Export report writes a JSON file with the model and evidence. For a refinement it also contains the starting model, the edit and the steps. Opening the file reconstructs the result and checks that the steps match before offering Open model. The 3 MiB file limit includes the models. The content IDs detect mismatch and staleness. They do not establish authorship. Treat reports as sensitive model files.

## Define a contract

Use Edit contracts to set finite minimum and maximum values for every port on every definition. Use an input requirement to restrict joint inputs and an output guarantee for promises involving at least one output. Enter a coefficient per participating port, leaving unused ones blank. Switch definitions to prepare multiple edits before choosing Check changes. A manual replacement replaces the entire contract for each listed definition.

The source field is `portContract`. The following is the original drive declaration for the example. References are public port IDs. Each inequality combines quantities in the same unit. Convert units explicitly in the component before publishing a relationship.

```json
{
  "ranges": {"supply": [0, 100], "shaft": [0, 80], "heat": [0, 25]},
  "provides": [
    {"name": "Shaft ceiling", "terms": {"shaft": 1, "supply": "-4/5"}, "max": 0},
    {"name": "Thermal ceiling", "terms": {"heat": 1, "supply": "-1/4"}, "max": 0}
  ]
}
```

For a customer support capacity model the same structure might bound admitted cases, the sum of work assigned to two queues and the amount resolved in one reporting interval. Include any shared operator or service budget as a joint requirement. A queue accumulating across intervals also needs a separate temporal analysis.

Each child must establish its local guarantees, and its caller must meet every input requirement before the child’s output relation can enter the parent calculation. Branches are ordered by their signal dependencies. A caller cannot assume a child guarantee to discharge the same child’s input requirement. Empty input sets fail explicitly.

## Use MCP economically

Use the [check-port-contracts skill](../../src/skills/check-port-contracts/SKILL.md). Start with one `inspect_assembly` request under `systems:read`.

```json
{
  "source": "conservation",
  "view": "structure",
  "structure": {"portContracts": {}}
}
```

Use a saved source ID for a real study. For missing declarations, request `show: "ports"` or `show: "clauses"`. Filter by `definition` when useful. These two pages describe the unedited source and return its ID. All further page parameters below belong inside `portContracts`, except for `offset` and `limit` which go at the top level. A page contains at most 12 entries. Use `next` as the following offset.

| Request | Additional values |
| --- | --- |
| Summary | No detail parameters. Read status, counts, first check, margins, proposal count and expected. |
| nodes, checks or proposals | Pin the summary’s expected. Repeat the same edit when inspecting a candidate. |
| limit, point or support | Add check and side. Side is boundary, local or installed. |
| difference | Add the ID of an explained gap. Each signed contribution is measured at the same witness, in reverse substitution order. |
| refinements | Repeat the refinement edit and pin the final expected. Read the stop reason and the proposed inequalities. |

For a single proposed rule use the summary’s edit. For automatic refinement pass `edit: {"expected":"<original pc_…>","refine":8}`. For a manual change pass `edit: {"source":"<fs_…>","definitions":{"drive":<complete contract>}}`. Omit the outer expected until you have the new result. Keep the original version and candidate result separate. A null boundary margin is a held obligation.

The refinement stops at `verified`, `step_limit`, `no_rule` or `work_limit`. The last three can leave unresolved checks. Read the new summary and remaining checks. Each proposed inequality cuts off a concrete witness of excess allowed by a contract. The method does not claim to find the shortest sequence or all possible relationships.

With `systems:design` and permission to save, call `save_assembly` on the original saved version with `patch.portContract` containing the same `edit` and `checked` set to the new expected. The service rebuilds the candidate, checks the result and saves a separate draft. Verify its parent ID and read the new summary. Reusing the proposal after the source changes is rejected.

## Boundaries and evidence

- This analysis concerns static affine information signals. Inputs bind to adjustable constants. Expose each signal once with a unit, and give every definition an output. Delays, cyclic guarantees, material flows on the interface, hidden dependencies and nonlinear public responses require different analyses. The result applies to the specified input domain, coefficients and installed copies. Recheck after changing settings or adding another installation.
- A check accepts up to 160 occurrences, 32 ports per definition, 32 clauses per role, 48 active input and child-output coordinates and 1,024 obligations. Additional limits cover expression work, rational sizes, LP effort and 2 MiB of proof data. Up to 32 gaps receive explanations and up to 16 proposals are returned. One refinement request takes 1 to 16 steps. Cumulative work limits are checked between steps.
- Decimal inputs represent the shortest round-tripping decimal text. Rational weights such as `"19/25"` retain the exact fraction. The engine uses exact fractions for proof decisions. Geometry uses approximations for display.
- Run `python3 -B scripts/verify-port-contracts.py` from the repository root. It independently enumerates the vertices of a two-input polygon, derives the response and boundary maxima, and checks primal and dual certificates. The seeded family includes 512 cases, 29,664 checked bounds and 48,896 supporting rows. All 256 gaps closed using 640 rules. There were also 128 verified originals and 128 installed failures. This is a regression set for this family.
- Run `lean -DwarningAsError=true kernels/structure/PortContracts.lean` with Lean 4.37.1. The twelve statements formalize abstract coverage, implication through bindings, acyclic composition, preservation under strengthening, upper and lower witnesses and the sum of signed substitutions. They do not verify the TypeScript implementation.
- Unit, signed permission and browser cases are in `tests/unit/port-contracts.test.ts`, `tests/unit/cloud-mcp.test.ts` and `tests/e2e/port-contracts.spec.ts`.

[Pacti](https://arxiv.org/abs/2303.17751) informs the use of contracts on public signals and composition through interfaces. [Clarke et al.](https://doi.org/10.1007/10722167_15) motivate using an abstract counterexample to improve a model. Fabric1 specializes that idea to cuts derived from exact affine response equations and rechecks every installed copy. It does not implement either paper in full.
