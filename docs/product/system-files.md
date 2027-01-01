# System files and Poggle imports

Move the plan and choose new bindings in the receiving workspace. A workflow transfer has its own format. Use **Export plan** on a system version for a `fabric1.system.v1` JSON file.

1. Inspect the plan and instructions for private data. Download only files you are authorized to transfer.
2. In the destination open **Systems → Import**. Choose a UTF-8 JSON file up to 512 KiB, paste a definition or [try the Poggle example](https://docs.admetos.si/pipes/lab#/systems?new=1&import=1).
3. Choose **Review import**. Inspect the graph, allowed effects, limits, dependencies and tasks. Resolve any local workflow slots. Check the workflow graph, authorization and credentials before use.
4. Choose **Use in editor** to replace the unsaved draft, then **Save version**. A new version pins the selected local workflows. Keep the source release for rollback.
5. Simulate every path, test the required outputs and review the evidence. A person controls publication and any limited test access.

## Transfer contract

The envelope has two keys, `format` and `plan`. Plans include names, descriptions, roles, skill references, rules, dependencies, instructions, acceptance criteria, approval gates and limits. Each distinct workflow reference becomes one `workflow_N` slot in topological order. Two tasks that used the same workflow share a slot. The importer also accepts a raw plan, validates it and divides its local references into slots. Verify the actual workflow in each destination before saving.

Exports omit release IDs, actors, receipts, event journals, test inputs, usage, run history, credentials, workflow snapshots and publication state. The application rejects common credential patterns. A plan can still contain sensitive free text, names, URLs or other business data. Inspect it before sharing.

The browser checks source text locally and sends the edited plan when saved. The MCP adapter receives the source you send it. Strip confidential data and provider settings before using the adapter. Neither path executes imported code. Treat embedded prompts as untrusted until reviewed.

## Poggle translation

The importer reads the graph from a workflow record or the graph object alone. The original editor sends node keys and saved records use stored node IDs. Each edge must contain one complete endpoint pair. Tests use both shapes.

| Source | Draft | Review |
| --- | --- | --- |
| Start | Project input | One start per graph. |
| Web search | Read-only researcher task | Supply authorized tools. Result contracts use a results array. |
| Web fetch | Read-only reader task | Supply approved references separately. No source URL binding is transferred. |
| Transform | Read-only analyst task | Review the prompt and required output field. |
| Subagent | Read-only specialist task | Choose a destination skill. Source grants and provider IDs stay behind. |
| Condition | Field rule | Use a direct source or start input, six comparison operators and an integer or quoted text. Wire both true and false handles. |
| Merge | Editor task | Wait for all parallel results or exactly one alternative plus any common inputs. Check the resulting JSON shape and the worker budget. |
| End | Reporter task | Define the final deliverable from active inputs. No implicit workspace snapshot is attached. |

A condition such as `{{start.orders[0].amount}} >= 1000` becomes `{"field":"orders.0.amount","op":"gte","value":1000}`. A missing field or mismatched type stops the project. [Field rules](field-rules.md) explains the runtime contract.

Opt in to include query and prompt text. The importer converts simple template references to descriptions of project input and worker result fields. A synthesis task can reference a source inside a direct merge if every incoming path supplies it. Unsupported placeholders and ambiguous joins require revision. Text that includes URLs or email addresses may be omitted and flagged. Verify worker output requirements after any translation.

Poggle providers, automatic fetches, subscriptions, execution history and scheduled triggers are outside this format. The import produces a reviewable Fabric1 procedure. Its runtime, costs and output contract can differ from those in Poggle.

## Agent transfer

Use the `transfer-a-system` skill. Read a transferable plan with `get_system` and `portable: true`. In the receiving workspace call `draft_system` with a name, goal, source object and any required bindings. The tool also accepts a Poggle graph in `source` and an optional `includeText` flag. Do not send steps or tasks alongside source. Inspect the notes, then re-read the destination plan and evaluate it. A tool result never grants permission to publish.

## Verification

The [contract tests](../../tests/unit/system-exchange.test.ts) include an opt-in compatibility check. Set `POGGLE_TEMPLATE_PATH` to a trusted checkout's `workflow_templates.ts` module and run `npx vitest run tests/unit/system-exchange.test.ts`. All five repository templates at Poggle c26504c converted and round-tripped with prompt inclusion both disabled and enabled. No original template text is required for the ordinary test suite. The MCP tests exercise draft creation, round-trip export and denial of premature launch. Browser checks exercise file downloads, imports, destination binding and review on desktop and mobile.
