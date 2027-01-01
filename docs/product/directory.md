# Connect a project to the Admetos graph

Open a published system's project. Choose **Admetos graph**. The project reference can be copied even when its tasks are private. A reference is an address. The recipient must authenticate and the source application decides what they can open.

## Decide whether to share

| Surface | Visibility | Who can change it |
| --- | --- | --- |
| Graph of work | Recent records the caller can view in the workspace | Derived from the underlying records |
| Optional Neo4j index | An explicitly synchronized structural projection with opaque identifiers | Workspace administrator |
| Admetos project activity | Installed applications with the relevant event or graph access | The organization controls its installation |
| Admetos task cards | Numbered task state, dependencies and an optional reference to another application | A signed-in administrator or owner, per project |
| Monitoring | Separate measurement and delivery settings | Workspace administrator |

A shared graph reveals the shape, timing and progress of the work. Obtain permission to disclose that information. Even anonymous task numbers may be sensitive. Internal task IDs, names, instructions, input, outputs, comments, identities, costs and provider responses are excluded from these cards. Regular project activity has its own contract. Sharing task cards does not change it.

1. Verify the installation in the intended Admetos organization. The data service needs the Events integration and matching organization membership. The web service needs an Events read grant to look up a related record. Keep service credentials in secret storage.
2. In the project choose **Share task graph**. Only regular projects qualify. Evaluation trials cannot be shared.
3. To relate a study or another record, paste its full Admetos object URN. The record must currently be visible in the same organization under this application's grant. A deleted record, an alias without a card, an unrelated organization's record or a local Pipes reference is insufficient. Confirm the number of cards.
4. Check the delivery receipts. A sent receipt means Events accepted the update. It says nothing about a subscriber opening it. A pending receipt can mean a more recent task state is still in transit. Check the installation and outbox for failures.
5. Select a task and copy its current reference. Open **Graph of work**, select the project and choose **Check links** to read up to two edges. The Admetos read is separate from the local window and from Neo4j. It returns identifiers and link metadata. Open the source app to check its content.

### Agent lookup

Use the `trace-a-project` skill. With explicit workspace grants for both `runs:read` and `systems:read`, call `get_work_graph` with the following arguments. Supply a project ID returned by the workspace. Omit the optional organization lookup for the least expensive path.

```json
{"focus":"project:prj_0123456789abcdef0123456789abcdef","depth":2,"limit":5,"admetos":true}
```

The local window is authoritative only for the records it contains. An Admetos result of `off` means the connection is absent. `unavailable` means the read failed. A result with `more` is incomplete. Do not report any of these as proof of absence. A shared reference follows two edges through a separate reference record. A single read visits at most 100 nodes, inspects up to 2,000 graph edges, returns at most 30 related identifiers and never follows remote URLs. Agents cannot enable or withdraw a sharing policy through this tool.

### Withdrawal and recovery

**Withdraw task graph** requests deletion of the current task subjects and the optional reference. Local projects, work history, ordinary project activities, external records and task leases remain in place. Previously delivered events, the sending service's outbox history, logs, exports and subscriber copies can persist under their own retention rules. Review those separately.

- Wait for every removal receipt before re-enabling sharing or uninstalling the app. If an administrator leaves, pending updates lose their authorization. Existing external cards can remain. Another active administrator can request withdrawal.
- A failed removal can be retried after repairing the connection. If the organization has disconnected the app, an administrator may need to restore the installation to complete removals. Check that the workspace still belongs to the original organization.
- Publication checks the project and policy revisions. Withdrawal can re-read a concurrently updated task up to three times after the initial attempt. Each attempt rechecks membership and the original policy revision. Every new sharing period has a fresh set of subjects. Ordering is monotonic within a period. Late acknowledgments cannot advance a new policy, and Events retains deletion markers to reject late older cards.
- A task with more than 19 prerequisites uses a second record to preserve every edge within the Events link limit. The maximum plan has 128 tasks and up to 32 dependencies per task. After changes to the event contract, run the integration checks below before enabling the feature.

### Evidence

`tests/unit/project-directory.test.ts` exercises the database mutations, membership fences, receipt tracking, a concurrent worker claim, fan-in and withdrawal. `tests/unit/connected-accounts.test.ts` installs the app through the sibling Admetos Accounts fixture, uses the Events worker with local D1, checks a synthetic cross-application link and replays a late delivery. `tests/e2e/project-sharing.spec.ts` checks an unconnected disposable workspace, then substitutes installed boundary responses for the browser flow. These checks do not prove production delivery for a particular tenant.
