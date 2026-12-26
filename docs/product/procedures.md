# Reviewed procedures across Admetos

[Try a three-step procedure](https://docs.admetos.si/pipes/lab#/systems?new=1&import=1&example=sop) · [Operating guide](https://docs.admetos.si/pipes/procedures) · [Transfer skill](../../src/skills/transfer-a-system/SKILL.md)

An operator can start with a reviewed checklist, introduce read-only preparation one checkpoint at a time, and keep every consequential decision with a person. Once published, the same system can be supervised in Operate. Fabric1 owns the executable graph and its evidence. A process in Operate has its own owners and state.

## Import an SOP

Read one authorized revision from Everest or Heat Ray. Copy only the approved title, category and checklist. Review the body separately. The importer ignores authors, run history, publication status and text outside the selected fields. Both a direct record and a record wrapped in `sop` work. The example contains synthetic data.

```json
{"title":"Supplier access","category":"ops","steps":[{"id":"scope","text":"Verify the request and evidence of ownership."},{"id":"review","text":"Check the proposed expiry and scope of access."}]}
```

Select **Systems → Import → Review import**. The default conversion produces a chain of 1–80 human decisions. Each step holds up to 400 characters. Full checkpoint text stays in the instructions when the graph label is abbreviated. Rejecting a step fails the project. Confirm deadlines with the owner. Initial timing allows at least an hour and ten minutes per step on longer checklists.

**Ask agents to prepare evidence** inserts a read-only task before each checkpoint, up to 64 steps or 128 tasks. Each preparation waits for the previous decision without receiving its output. Project input is still available to all participating agents. Supply the minimum necessary information. The agent receives no skills or external effects from the conversion. A worker still needs a restricted runtime. Verify its claims independently.

Via MCP use `draft_system` with a name, goal, source object and optional `assist:true`. Inspect the normalized plan and costs, run `evaluate_system`, and ask a person to review the exact version. Passing simulations say nothing about the truth of the evidence or whether a human will agree.

## Give Operate a process

Use **Prepare an Operate handoff** on a published version. Confirm the list and organization in Operate. Alternatively call `get_system` with the version and `"operate":{"listId":"<verified>","mode":"supervision"}`.

| Mode | What travels | What stays in Fabric1 |
| --- | --- | --- |
| Manual checklist | Name, goal, ordered titles, roles, instructions, acceptance criteria and one required human approval per review step | Workers, grants, scheduling, costs, actual results and history |
| Project supervision | System name and three standard tasks for approval of the brief, project tracking and sign-off on the outcome | Goal, task details, graph, project input, all runtime state and evidence |

A checklist requires a single ordered chain of up to 30 steps. Instructions, role and acceptance text must fit 2,000 characters per step. Pinned workflows, explicit skills, parallel work, decisions, restricted input links and external writes require supervision. Both modes include the immutable source version and its Admetos reference. A reference conveys no permission to read it. The lab uses a placeholder list and omits the reference.

The download or read call only prepares arguments. With separate authorization, an operator or agent can discover Operate’s `create_process` through the Admetos MCP gateway and submit them there. The narrow public catalog may omit this tool. Confirm the returned process ID, gates and roles. Check for an existing process after ambiguous failures. A process does not launch a Fabric1 project, synchronize approvals or assert equivalence with a Company OS document. Ask the owning app to establish canonical identity when appropriate.

## Regression evidence

Checked the source contracts in Heat Ray `9296f7d`, the historical Everest release `4453282` and Operate `e2cc437`. The optional local test loads all five real SOP templates and validates both modes with Operate’s process, source and gate normalizers. Private code and fixture text stay in the source repositories. Set `EVEREST_TEMPLATES` and `OPERATE_PROCESS` to the corresponding local TypeScript modules to repeat that check.

- [Domain tests](../../tests/unit/procedures.test.ts) cover order, rejection, note isolation, limits and disclosure.
- [Protocol tests](../../tests/unit/cloud-mcp.test.ts) cover drafts, human publication and both handoff modes.
- [Browser tests](../../tests/e2e/procedure-exchange.spec.ts) exercise both downloads and all three human decisions on desktop and phone without a network write.
