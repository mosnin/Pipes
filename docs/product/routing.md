# Decisions, merges and path evidence

[Open the routing example](https://docs.admetos.si/pipes/lab#/systems?new=1&example=routing) · [Product map](README.md) · [Project sharing](directory.md)

Use a decision when a team should choose one course of action. Use parallel required dependencies when every result is needed. For a repeated procedure with back edges, use a bounded workflow loop inside a task. Project plans remain directed acyclic graphs.

## Try a support request

1. Open **Systems → New system → Start from → Support routing**. The first worker can route a request to billing, technical support or clarification.
2. Select each **Preview path** option. Dashed inactive cards remain visible. Switch to **Tasks** for the dependency list.
3. To create a new decision, select a read-only agent task and open **Branching and merges**. Enter comma-separated names and choose **Create branches**. The editor inserts one task per label and a shared exit. Existing consumers receive that exit. Check their instructions and edit each new task before saving.
4. Choose **Save version**, then **Run evaluation**. Compare the version and candidate under the same scenario draws. Examine **Path checks** before approving the exact version.
5. In the public sample choose **Publish this version**, **Confirm publication**, then **Start project** with a fictional input such as “technical issue with a printer”. Choose **Simulate team**. Three tasks run and two are skipped. The sample matches a route name from the input. If nothing matches it chooses `unclear` or the first declared label. It never calls a live worker or sends a reply.
6. In a connected workspace assign workers with the required roles. A human may also claim the decision, select a route and supply evidence. A successful decision is immutable for that attempt. A held external effect still requires human reconciliation.

## Build through the Admetos gateway

Use `admetos_search` to discover `pipes_draft_system` and invoke it through `admetos_call`. A direct client uses `draft_system`. Supply an object of this form.

```json
{
  "name": "Request triage",
  "goal": "Prepare a response without sending it.",
  "tasks": [
    {"id":"classify","title":"Identify the service","routes":["billing","other"],"role":"Triage"},
    {"id":"a","title":"Check invoice policy","needs":["classify"],"when":{"task":"classify","route":"billing"}},
    {"id":"b","title":"Identify missing information","needs":["classify"],"when":{"task":"classify","route":"other"}},
    {"id":"draft","title":"Write a reply","needs":["a","b"],"merge":["a","b"]}
  ]
}
```

- Only a read-only agent task can choose a route. Declare two to eight unique labels of one to 48 characters. Start with an ASCII letter. Use letters, digits, underscores or hyphens. The server reserves object prototype names.
- Every label needs an outgoing branch. A `when` condition checks a named immediate dependency. When a required dependency is skipped, all of its ordinary dependents skip too. A merge waits for a single completed alternative and for every other alternative to be skipped. Other requirements must all complete. Use `waitOnly` to withhold a result while retaining the scheduling edge.
- The compiler explores every feasible route combination up to 32 paths, including nested decisions. It rejects unknown cases, unreachable tasks, competing alternatives and external actions missing a direct human approval on any active path. Merge conditional exits before reusing a published system in a larger plan.
- Use `work_project` with `op: "claim"`. When `work.routes` is present, return one label as `route` with a successful report and put supporting evidence in `result`. Failed reports omit the label. An invalid choice never opens a branch. Preserve the idempotency key for an identical retry. Change the key for new work.
- A skipped task has no holder, charge or output. A merged worker sees the active direct inputs only. The dispatcher never sends skipped work to a worker. Admetos graph cards represent inactive tasks as canceled and omit route labels.

## Interpret evidence

The simulation samples complete paths with equal probability. It uses the same environment and path draws for both policies. Additional paired scenarios force every possible path. The per-path count is the requested trial count clamped to 48–128. Every path on the published version must clear its target using the lower 95% Wilson bound. The proposed policy also needs zero observed paired regressions. Individual bounds do not imply a simultaneous confidence guarantee across paths. A path forecast estimates scheduling under supplied assumptions. It cannot establish classification accuracy.

For accuracy, register an answer test with `grader: "route"` and `output` set to the decision task. Choose a decision present on every path. Each expected string must be an exact label in each compared version. Trials grade the recorded choice even if the worker wrote a different label in its free-text result. A project that does not complete fails the test. The precision table includes only completed trials grouped by actual choice. Repetitions count individually there and jointly in the consistent-case measure. Reference strings stay in the private suite. Keep a fresh confirmation set outside the tuning loop.

For live results, open **Observed outcomes** or call `measure_system`. Check which paths ran, the number of unsafe reviews, completion, accepted reviews, cost and P95. Compare the path mix to the equal-weight forecast. Projects with unresolved decisions count in overall reliability. They remain outside path-specific estimates. Cancellations and answer trials are separate. Queue replay currently requires a fixed set of executed tasks.

Use [route voting](voting.md) to evaluate whether a repeated decision corrects enough mistakes to justify its cost. Keep distinct human approval steps for consequential actions.
