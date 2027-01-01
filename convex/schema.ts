import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  // Closed set of versioned builder records. The guarded handlers check each payload against its domain schema.
  agent_records: defineTable({
    kind: v.string(), workspaceId: v.id("workspaces"), systemId: v.optional(v.id("systems")),
    runId: v.optional(v.id("agent_runs")), singleton: v.optional(v.string()), data: v.any()
  }).index("by_workspace", ["workspaceId", "kind"])
    .index("by_workflow", ["workspaceId", "kind", "systemId"])
    .index("by_run", ["runId", "kind"])
    .index("by_singleton", ["workspaceId", "kind", "singleton"]),
  users: defineTable({
    externalId: v.string(),
    emailKey: v.optional(v.string()),
    email: v.string(),
    name: v.string(),
    createdAt: v.string(),
    updatedAt: v.string()
  }).index("by_external", ["externalId"]).index("by_email", ["email"]).index("by_email_key", ["emailKey"]),
  workspaces: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    slug: v.string(),
    plan: v.union(v.literal("Free"), v.literal("Pro"), v.literal("Builder")),
    admetosOrgId: v.optional(v.string()),
    // Pipes was removed from the org, or the org deleted; cleared by the next sign-in through it.
    admetosEndedAt: v.optional(v.number()),
    createdAt: v.string(),
    updatedAt: v.string()
  }).index("by_owner", ["ownerId"]).index("by_admetos_org", ["admetosOrgId"]).index("by_slug", ["slug"]),
  workspace_members: defineTable({
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
    role: v.union(v.literal("Owner"), v.literal("Admin"), v.literal("Editor"), v.literal("Commenter"), v.literal("Viewer")),
    createdAt: v.string(),
    updatedAt: v.string()
  }).index("by_workspace", ["workspaceId"]).index("by_workspace_user", ["workspaceId", "userId"]).index("by_user", ["userId"]),
  systems: defineTable({
    workspaceId: v.id("workspaces"),
    createdBy: v.id("users"),
    name: v.string(),
    description: v.string(),
    archivedAt: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string()
  }).index("by_workspace", ["workspaceId"]),
  system_nodes: defineTable({
    systemId: v.id("systems"),
    type: v.string(),
    title: v.string(),
    description: v.optional(v.string()),
    position: v.object({ x: v.number(), y: v.number() }),
    portIds: v.array(v.string()),
    config: v.optional(v.any()),
    createdAt: v.string(),
    updatedAt: v.string()
  }).index("by_system", ["systemId"]),
  system_pipes: defineTable({
    systemId: v.id("systems"),
    fromNodeId: v.id("system_nodes"),
    fromPortId: v.string(),
    toNodeId: v.id("system_nodes"),
    toPortId: v.string(),
    createdAt: v.string(),
    updatedAt: v.string()
  }).index("by_system", ["systemId"]),
  system_groups: defineTable({ systemId: v.id("systems"), title: v.string(), nodeIds: v.array(v.id("system_nodes")), createdAt: v.string(), updatedAt: v.string() }).index("by_system", ["systemId"]),
  system_annotations: defineTable({ systemId: v.id("systems"), authorId: v.id("users"), text: v.string(), x: v.number(), y: v.number(), createdAt: v.string(), updatedAt: v.string() }).index("by_system", ["systemId"]),
  system_comments: defineTable({ systemId: v.id("systems"), authorId: v.id("users"), body: v.string(), nodeId: v.optional(v.id("system_nodes")), createdAt: v.string(), updatedAt: v.string() }).index("by_system", ["systemId"]),
  system_versions: defineTable({ systemId: v.id("systems"), authorId: v.id("users"), name: v.string(), snapshot: v.string(), createdAt: v.string() }).index("by_system", ["systemId"]),
  system_invites: defineTable({
    workspaceId: v.id("workspaces"),
    email: v.string(),
    role: v.string(),
    token: v.string(),
    status: v.union(v.literal("pending"), v.literal("accepted"), v.literal("canceled"), v.literal("expired")),
    invitedBy: v.id("users"),
    acceptedBy: v.optional(v.id("users")),
    acceptedAt: v.optional(v.string()),
    canceledAt: v.optional(v.string()),
    expiresAt: v.string(),
    createdAt: v.string()
  }).index("by_workspace", ["workspaceId"]).index("by_token", ["token"]),
  system_presence: defineTable({ systemId: v.id("systems"), userId: v.id("users"), sessionId: v.string(), selectedNodeId: v.optional(v.id("system_nodes")), editingTarget: v.optional(v.string()), cursor: v.optional(v.object({ x: v.number(), y: v.number() })), lastSeenAt: v.string(), updatedAt: v.string() }).index("by_system", ["systemId"]).index("by_system_user_session", ["systemId", "userId", "sessionId"]),
  plan_state: defineTable({
    workspaceId: v.id("workspaces"),
    plan: v.union(v.literal("Free"), v.literal("Pro"), v.literal("Builder")),
    status: v.union(v.literal("active"), v.literal("canceled"), v.literal("past_due"), v.literal("trialing")),
    externalCustomerId: v.optional(v.string()),
    externalSubscriptionId: v.optional(v.string()),
    /** Provider timestamp of the last billing event applied; older events are ignored. */
    lastEventAt: v.optional(v.number()),
    updatedAt: v.string()
  }).index("by_workspace", ["workspaceId"]),
  /** Billing provider events seen, by event id, so a redelivery changes nothing. */
  billing_events: defineTable({
    eventId: v.string(),
    workspaceId: v.id("workspaces"),
    occurredAt: v.number(),
    outcome: v.union(v.literal("applied"), v.literal("stale"), v.literal("superseded")),
    receivedAt: v.string()
  }).index("by_event", ["eventId"]),
  agent_tokens: defineTable({
    workspaceId: v.id("workspaces"),
    name: v.string(),
    capabilities: v.array(v.string()),
    mcp: v.optional(v.object({ tools: v.array(v.string()), capabilities: v.array(v.string()) })),
    systemId: v.optional(v.id("systems")),
    tokenHash: v.string(),
    tokenPreview: v.string(),
    membershipId: v.optional(v.id("workspace_members")),
    pausedAt: v.optional(v.string()),
    expiresAt: v.optional(v.string()),
    revision: v.optional(v.number()),
    reviewedBy: v.optional(v.id("users")),
    reviewedAt: v.optional(v.string()),
    reviewDueAt: v.optional(v.string()),
    createdByUserId: v.id("users"),
    createdAt: v.string(),
    lastUsedAt: v.optional(v.string()),
    revokedAt: v.optional(v.string())
  }).index("by_workspace", ["workspaceId"]).index("by_token_hash", ["tokenHash"]).index("by_creator", ["createdByUserId"]),
  audit_events: defineTable({
    actorType: v.union(v.literal("user"), v.literal("agent"), v.literal("system")),
    actorId: v.string(),
    workspaceId: v.id("workspaces"),
    action: v.string(),
    targetType: v.string(),
    targetId: v.optional(v.string()),
    outcome: v.union(v.literal("success"), v.literal("failure")),
    metadata: v.optional(v.string()),
    systemId: v.optional(v.id("systems")),
    createdAt: v.string()
  }).index("by_workspace", ["workspaceId"]).index("by_workspace_actor", ["workspaceId", "actorType"]).index("by_workspace_action", ["workspaceId", "action"]),
  idempotency_keys: defineTable({
    workspaceId: v.id("workspaces"),
    actorId: v.string(),
    route: v.string(),
    key: v.string(),
    requestHash: v.string(),
    responseJson: v.string(),
    statusCode: v.number(),
    createdAt: v.string()
  }).index("by_lookup", ["workspaceId", "actorId", "route", "key"]),
  // One membership per active role, plus a deadline index. No project inputs or results.
  workOffers: defineTable({
    workspaceId: v.string(), projectId: v.string(), selector: v.string(), position: v.number()
  })
    .index("by_project", ["workspaceId", "projectId"])
    .index("by_selector", ["workspaceId", "selector", "position"]),

  // Numeric only. Keep task content, actors and event IDs out of the read model.
  usage_totals: defineTable({
    workspaceId: v.string(), refId: v.string(), shard: v.number(),
    counts: v.object({
      byMetric: v.object({
        run_started: v.number(), step_completed: v.number(), api_call: v.number(), mcp_call: v.number(),
        webhook_received: v.number(), decision_fast: v.number(), decision_deliberate: v.number()
      }),
      daily: v.array(v.object({ day: v.string(), runs: v.number(), steps: v.number(), calls: v.number() })),
      costMicros: v.number()
    })
  }).index("by_month", ["workspaceId", "refId", "shard"]),
  documents: defineTable({
    summarized: v.optional(v.literal(true)),
    kind: v.string(),
    docId: v.string(),
    workspaceId: v.string(),
    refId: v.optional(v.string()),
    data: v.any(),
    createdAt: v.string(),
    updatedAt: v.string()
  })
    .index("by_kind_doc", ["kind", "docId"])
    .index("by_kind_workspace", ["kind", "workspaceId"])
    .index("by_kind_workspace_ref", ["kind", "workspaceId", "refId"])
    .index("by_usage_state", ["kind", "summarized", "workspaceId", "refId"])
    .index("by_kind_workspace_ref_updated", ["kind", "workspaceId", "refId", "updatedAt"])
    .index("by_kind_workspace_updated", ["kind", "workspaceId", "updatedAt"])
    .index("by_kind_ref", ["kind", "refId"]),
  rate_limits: defineTable({
    bucket: v.string(),
    windowStart: v.string(),
    count: v.number(),
    updatedAt: v.string()
  }).index("by_bucket_window", ["bucket", "windowStart"]),
  feedback_items: defineTable({
    workspaceId: v.id("workspaces"),
    createdBy: v.id("users"),
    actorType: v.union(v.literal("user"), v.literal("agent")),
    actorId: v.string(),
    category: v.union(v.literal("bug"), v.literal("ux"), v.literal("feature_request"), v.literal("reliability"), v.literal("billing"), v.literal("other")),
    severity: v.union(v.literal("low"), v.literal("medium"), v.literal("high")),
    summary: v.string(),
    details: v.string(),
    page: v.string(),
    systemId: v.optional(v.id("systems")),
    userEmail: v.optional(v.string()),
    status: v.union(v.literal("new"), v.literal("reviewing"), v.literal("closed")),
    createdAt: v.string(),
    updatedAt: v.string()
  }).index("by_workspace", ["workspaceId"]),
  agent_sessions: defineTable({
    workspaceId: v.id("workspaces"),
    systemId: v.optional(v.id("systems")),
    title: v.string(),
    createdBy: v.id("users"),
    createdAt: v.string(),
    updatedAt: v.string()
  }).index("by_workspace", ["workspaceId"]),
  agent_runs: defineTable({
    sessionId: v.id("agent_sessions"),
    workspaceId: v.id("workspaces"),
    systemId: v.optional(v.id("systems")),
    status: v.string(),
    userMessageId: v.id("agent_messages"),
    startedAt: v.optional(v.string()),
    endedAt: v.optional(v.string()),
    error: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string()
  }).index("by_session", ["sessionId"]),
  agent_messages: defineTable({
    sessionId: v.id("agent_sessions"),
    runId: v.optional(v.id("agent_runs")),
    workspaceId: v.id("workspaces"),
    systemId: v.optional(v.id("systems")),
    role: v.string(),
    body: v.string(),
    createdAt: v.string()
  }).index("by_session", ["sessionId"]).index("by_run", ["runId"]),
  agent_run_events: defineTable({
    sessionId: v.id("agent_sessions"),
    runId: v.id("agent_runs"),
    workspaceId: v.id("workspaces"),
    systemId: v.optional(v.id("systems")),
    type: v.string(),
    at: v.string(),
    sequence: v.number(),
    text: v.optional(v.string()),
    status: v.optional(v.string()),
    metadata: v.optional(v.string())
  }).index("by_run", ["runId"]).index("by_session", ["sessionId"]),
  graph_action_proposals: defineTable({
    runId: v.id("agent_runs"),
    sessionId: v.id("agent_sessions"),
    workspaceId: v.id("workspaces"),
    targetSystemId: v.id("systems"),
    actionId: v.string(),
    actionType: v.string(),
    actorType: v.string(),
    actorId: v.string(),
    payload: v.string(),
    rationale: v.string(),
    riskClass: v.string(),
    applyMode: v.string(),
    sequence: v.number(),
    validationStatus: v.string(),
    status: v.string(),
    proposedAt: v.string(),
    appliedAt: v.optional(v.string()),
    reviewDecision: v.optional(v.string()),
    error: v.optional(v.string())
  }).index("by_run", ["runId"]).index("by_system", ["targetSystemId"]).index("by_workspace", ["workspaceId"]),
  applied_graph_actions: defineTable({
    proposalId: v.id("graph_action_proposals"),
    runId: v.id("agent_runs"),
    sessionId: v.id("agent_sessions"),
    workspaceId: v.id("workspaces"),
    targetSystemId: v.id("systems"),
    actionType: v.string(),
    appliedAt: v.string(),
    validationIssueCount: v.number(),
    versionCheckpointId: v.optional(v.id("versions"))
  }).index("by_run", ["runId"]).index("by_system", ["targetSystemId"]),
  run_plans: defineTable({
    runId: v.id("agent_runs"),
    workspaceId: v.id("workspaces"),
    systemId: v.id("systems"),
    summary: v.string(),
    status: v.string(),
    confidence: v.number(),
    requiresApproval: v.boolean(),
    stepsJson: v.string(),
    createdAt: v.string(),
    updatedAt: v.string()
  }).index("by_run", ["runId"]),
  tool_calls: defineTable({
    runId: v.id("agent_runs"),
    workspaceId: v.id("workspaces"),
    systemId: v.id("systems"),
    toolName: v.string(),
    inputJson: v.string(),
    outputJson: v.optional(v.string()),
    status: v.string(),
    error: v.optional(v.string()),
    startedAt: v.string(),
    completedAt: v.optional(v.string())
  }).index("by_run", ["runId"]),
  approval_requests: defineTable({
    runId: v.id("agent_runs"),
    proposalId: v.id("graph_action_proposals"),
    workspaceId: v.id("workspaces"),
    systemId: v.id("systems"),
    targetType: v.string(),
    targetRef: v.string(),
    reason: v.string(),
    status: v.string(),
    decisionNote: v.optional(v.string()),
    requestedAt: v.string(),
    decidedAt: v.optional(v.string()),
    decidedBy: v.optional(v.id("users"))
  }).index("by_run", ["runId"]).index("by_system", ["systemId"]),
  run_stage_records: defineTable({
    runId: v.id("agent_runs"),
    workspaceId: v.id("workspaces"),
    systemId: v.id("systems"),
    stage: v.string(),
    status: v.string(),
    summary: v.optional(v.string()),
    at: v.string()
  }).index("by_run", ["runId"]),
  plan_revisions: defineTable({
    runId: v.id("agent_runs"),
    workspaceId: v.id("workspaces"),
    systemId: v.id("systems"),
    version: v.number(),
    summary: v.string(),
    critique: v.optional(v.string()),
    assumptionsJson: v.string(),
    openQuestionsJson: v.string(),
    unresolvedRisksJson: v.string(),
    recommendedNextStepsJson: v.string(),
    createdAt: v.string()
  }).index("by_run", ["runId"]),
  role_activities: defineTable({
    runId: v.id("agent_runs"),
    workspaceId: v.id("workspaces"),
    systemId: v.id("systems"),
    stage: v.string(),
    role: v.string(),
    summary: v.string(),
    startedAt: v.string(),
    completedAt: v.optional(v.string())
  }).index("by_run", ["runId"]),
  proposal_batches: defineTable({
    runId: v.id("agent_runs"),
    workspaceId: v.id("workspaces"),
    systemId: v.id("systems"),
    stage: v.string(),
    summary: v.string(),
    rationale: v.string(),
    proposalIdsJson: v.string(),
    status: v.string(),
    createdAt: v.string(),
    updatedAt: v.string(),
    reviewerNote: v.optional(v.string())
  }).index("by_run", ["runId"]),
  sub_agent_tasks: defineTable({
    runId: v.id("agent_runs"),
    workspaceId: v.id("workspaces"),
    systemId: v.id("systems"),
    stage: v.string(),
    role: v.string(),
    skillId: v.string(),
    title: v.string(),
    contextPackJson: v.string(),
    status: v.string(),
    createdAt: v.string(),
    startedAt: v.optional(v.string()),
    completedAt: v.optional(v.string()),
    error: v.optional(v.string())
  }).index("by_run", ["runId"]),
  sub_agent_results: defineTable({
    taskId: v.id("sub_agent_tasks"),
    runId: v.id("agent_runs"),
    workspaceId: v.id("workspaces"),
    systemId: v.id("systems"),
    planSummary: v.optional(v.string()),
    critique: v.optional(v.string()),
    proposedActionTypesJson: v.string(),
    openQuestionsJson: v.string(),
    conflictSignalsJson: v.string(),
    createdAt: v.string()
  }).index("by_run", ["runId"]),
  skill_invocations: defineTable({
    taskId: v.id("sub_agent_tasks"),
    runId: v.id("agent_runs"),
    workspaceId: v.id("workspaces"),
    systemId: v.id("systems"),
    skillId: v.string(),
    inputSummary: v.string(),
    status: v.string(),
    outputSummary: v.optional(v.string()),
    createdAt: v.string(),
    completedAt: v.optional(v.string())
  }).index("by_run", ["runId"]),
  orchestration_steps: defineTable({
    runId: v.id("agent_runs"),
    workspaceId: v.id("workspaces"),
    systemId: v.id("systems"),
    stage: v.string(),
    decision: v.string(),
    summary: v.string(),
    at: v.string()
  }).index("by_run", ["runId"]),
  reconciliation_records: defineTable({
    runId: v.id("agent_runs"),
    workspaceId: v.id("workspaces"),
    systemId: v.id("systems"),
    inputTaskIdsJson: v.string(),
    decision: v.string(),
    summary: v.string(),
    createdAt: v.string()
  }).index("by_run", ["runId"]),
  memory_entries: defineTable({
    workspaceId: v.id("workspaces"),
    systemId: v.optional(v.id("systems")),
    sessionId: v.optional(v.id("agent_sessions")),
    runId: v.optional(v.id("agent_runs")),
    scope: v.string(),
    type: v.string(),
    source: v.string(),
    confidence: v.string(),
    status: v.string(),
    title: v.string(),
    summary: v.string(),
    detail: v.optional(v.string()),
    tagsJson: v.string(),
    provenanceJson: v.string(),
    staleAfter: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string()
  }).index("by_workspace", ["workspaceId"]).index("by_system", ["systemId"]),
  builder_strategies: defineTable({
    workspaceId: v.id("workspaces"),
    systemId: v.optional(v.id("systems")),
    scope: v.string(),
    name: v.string(),
    summary: v.string(),
    planningDirectivesJson: v.string(),
    batchingDirectivesJson: v.string(),
    reviewPosture: v.string(),
    confidence: v.string(),
    status: v.string(),
    createdAt: v.string(),
    updatedAt: v.string()
  }).index("by_workspace", ["workspaceId"]).index("by_system", ["systemId"]),
  pattern_artifacts: defineTable({
    workspaceId: v.id("workspaces"),
    systemId: v.id("systems"),
    runId: v.optional(v.id("agent_runs")),
    scope: v.string(),
    title: v.string(),
    summary: v.string(),
    intendedUse: v.string(),
    inputContractSummary: v.string(),
    outputContractSummary: v.string(),
    riskNotes: v.string(),
    tagsJson: v.string(),
    provenanceJson: v.string(),
    status: v.string(),
    createdAt: v.string(),
    updatedAt: v.string()
  }).index("by_workspace", ["workspaceId"]).index("by_system", ["systemId"]),
  reusable_subsystem_patterns: defineTable({
    patternArtifactId: v.id("pattern_artifacts"),
    workspaceId: v.id("workspaces"),
    systemId: v.id("systems"),
    subsystemId: v.string(),
    subsystemSummary: v.string(),
    tagsJson: v.string(),
    createdAt: v.string()
  }).index("by_workspace", ["workspaceId"]).index("by_system", ["systemId"]),
  decision_records: defineTable({
    workspaceId: v.id("workspaces"),
    systemId: v.optional(v.id("systems")),
    runId: v.optional(v.id("agent_runs")),
    category: v.string(),
    title: v.string(),
    decision: v.string(),
    rationale: v.string(),
    state: v.string(),
    confidence: v.string(),
    staleAfter: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string()
  }).index("by_workspace", ["workspaceId"]).index("by_system", ["systemId"]),
  session_continuation_refs: defineTable({
    workspaceId: v.id("workspaces"),
    systemId: v.id("systems"),
    fromRunId: v.id("agent_runs"),
    toRunId: v.id("agent_runs"),
    attachedMemoryEntryIdsJson: v.string(),
    attachedPatternIdsJson: v.string(),
    attachedDecisionIdsJson: v.string(),
    strategyId: v.optional(v.id("builder_strategies")),
    summary: v.string(),
    createdAt: v.string()
  }).index("by_system", ["systemId"]).index("by_to_run", ["toRunId"]),
  // A reviewed migration is inert until the designated org owner signs in through Accounts.
  admetos_transfers: defineTable({
    workspaceId: v.id("workspaces"), ownerId: v.id("users"), orgId: v.string(), issuer: v.string(),
    subject: v.string(), reference: v.string(), state: v.union(v.literal("staged"), v.literal("canceled"), v.literal("applied")),
    expiresAt: v.number(), createdAt: v.number(), closedAt: v.optional(v.number())
  }).index("by_destination", ["orgId", "state"]).index("by_source", ["workspaceId", "state"]),
  admetos_identities: defineTable({
    issuer: v.string(),
    subject: v.string(),
    externalId: v.string(),
    createdAt: v.number(),
    // person.erased named the subject: never signed in again.
    erasedAt: v.optional(v.number())
  }).index("by_subject", ["issuer", "subject"]).index("by_external", ["externalId"]),
  admetos_sessions: defineTable({
    issuer: v.string(),
    subject: v.string(),
    sid: v.union(v.string(), v.null()),
    externalId: v.string(),
    email: v.string(),
    // Optional so rows stored before it was recorded still validate; those read as unverified.
    emailVerified: v.optional(v.boolean()),
    name: v.string(),
    workspaceId: v.string(),
    orgSlug: v.optional(v.string()),
    expiresAt: v.number(),
    revokedAt: v.union(v.number(), v.null()),
    createdAt: v.number()
  }).index("by_sid", ["issuer", "sid"]).index("by_subject", ["issuer", "subject"]).index("by_external", ["externalId"]).index("by_workspace", ["workspaceId"]),
  admetos_logout_jtis: defineTable({
    issuer: v.string(),
    jti: v.string(),
    expiresAt: v.number()
  }).index("by_jti", ["issuer", "jti"]).index("by_expiry", ["expiresAt"]),
  // Bus subscriptions per org; the signing secret is sealed by the Next.js server (src/lib/admetos/subscriptions.ts).
  admetos_subscriptions: defineTable({
    orgId: v.string(),
    subscriptionId: v.string(),
    filter: v.string(),
    endpoint: v.string(),
    sealedSecret: v.string(),
    createdAt: v.number()
  }).index("by_org", ["orgId"]),
  // One row per (org, event id), written in the mutation that applies the event, so a redelivery changes nothing.
  admetos_inbound_events: defineTable({
    orgId: v.string(),
    eventId: v.string(),
    type: v.string(),
    receivedAt: v.number()
  }).index("by_org_event", ["orgId", "eventId"]),
  // The newest Accounts membership version applied per (issuer, org, person)
  // (src/lib/admetos/membership.ts). Keyed by the Admetos names, so it outlives
  // the membership and the workspace.
  admetos_membership_marks: defineTable({
    issuer: v.string(),
    orgId: v.string(),
    subject: v.string(),
    version: v.number(),
    updatedAt: v.number()
  }).index("by_person", ["issuer", "orgId", "subject"]),
  // Admetos agents whose tokens for an org are refused: agent.revoked, Govern's agent events.
  admetos_agent_blocks: defineTable({
    orgId: v.string(),
    agentId: v.string(),
    reason: v.union(v.literal("revoked"), v.literal("govern_deleted"), v.literal("govern_status")),
    at: v.number()
  }).index("by_org_agent", ["orgId", "agentId"]),
  // Events written in the same mutation as the change they announce, drained by
  // convex/admetosOutbox.ts. Rules in src/lib/admetos/outbox.ts.
  admetos_outbox: defineTable({
    eventId: v.string(),
    orgId: v.string(),
    workspaceId: v.string(),
    envelope: v.any(),
    traceparent: v.string(),
    status: v.union(v.literal("pending"), v.literal("sent"), v.literal("dead")),
    attempts: v.number(),
    nextAttemptAt: v.number(),
    claimId: v.optional(v.string()),
    lastError: v.optional(v.string()),
    createdAt: v.number(),
    sentAt: v.optional(v.number()),
    deadAt: v.optional(v.number()),
    redrivenAt: v.optional(v.number())
  })
    .index("by_event", ["eventId"])
    .index("by_workspace_status_created", ["workspaceId", "status", "createdAt"])
    .index("by_status_due", ["status", "nextAttemptAt"])
    .index("by_status_sent", ["status", "sentAt"])
    .index("by_status_dead", ["status", "deadAt"])
});
