# Recover a calculation that cannot start

The browser checks that its local calculation module finished loading before handing it a model or a selected file. This applies to changeover rounds, dispatch windows, contribution studies, repair planning, outage budgets and hourly rate checks.

The worker sends a readiness marker only after it has registered its calculation handler. A failed constructor, module error or lack of a response allows one new worker. The first load has eight seconds, followed by a 400 ms gap and up to twelve seconds for the second. These are foreground timer values. Browser scheduling can delay timers. When both loads fail, check the network and retry the study.

The startup deadline ends when the module reports ready. It does not limit the duration of the calculation. If a worker fails after receiving the job, inspect the input and any reported error before starting another study. The browser never resends the first payload on its own. File transfer and decoding errors also stop immediately. Switching views or stopping an active study cancels outstanding startup work. Callbacks from discarded workers cannot publish a result.

This is a local browser control. It does not retry an agent, external action, API call or project. The marker coordinates local module loading. It does not authenticate the worker or prove the calculation correct.

## Checks

Run `npx vitest run tests/unit/calculation.test.ts` to check the state transitions, startup limits, cancellation, late callbacks and delivery count. In the browser suite, `tests/e2e/calculation-start.spec.ts` intercepts worker construction in an isolated test tab. It checks failure followed by success, two failures and two stalls. In the successful case two modules receive one job each, in dependency order. The failed module gets no model. The test also checks that no handoff project is offered when the load fails.
