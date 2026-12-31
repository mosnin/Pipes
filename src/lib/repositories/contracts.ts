import type { GrantRequest, GrantResult, GrantState, TokenSummary, ToolGrant } from "@/domain/permissions/grants";
import type { Plan, Role } from "@/domain/pipes_schema_v1/schema";
import type { RecordChange } from "@/lib/admetos/events-contract";
import type { InviteAcceptor } from "@/lib/invites/accept";
import type { DocumentListScope } from "@/lib/convex/documentScope";
import type { AgentRun, AgentSession, ApprovalRequest, RunEvent, RunMessage, RunPlan, RunStatus, ToolCallRecord } from "@/domain/agent_builder/model";
import type { AppliedGraphActionRecord, GraphActionProposal, GraphActionProposalStatus } from "@/domain/agent_builder/actions";
import type { PlanRevision, ProposalBatch, RoleActivity, StageRecord } from "@/domain/agent_builder/staged";
import type { OrchestrationStep, ReconciliationRecord, SkillInvocation, SubAgentResult, SubAgentTask } from "@/domain/agent_builder/sub_agents";
import type { BuilderStrategy, DecisionRecord, MemoryEntry, PatternArtifact, ReusableSubsystemPattern, SessionContinuationRef } from "@/domain/agent_builder/memory";
import type { EvaluationRecord, LearningArtifact, PatternDemotionRecord, PatternPromotionRecord, SkillPerformanceRecord, StrategyPerformanceRecord } from "@/domain/agent_builder/evaluation";
import type { ApprovalParticipantRecord, HandoffRecord, ReviewComment, ReviewDecisionRecord, ReviewThread, RevisionRequest, RunReviewer, SharedRunVisibilityState } from "@/domain/agent_builder/collaboration";
import type { AgentPolicy, EscalationRecord, PolicyDecisionRecord, RunPolicySnapshot, RuntimeUsageRecord } from "@/domain/agent_builder/policy";

export type AppContext = {
  userId: string;
  workspaceId: string;
  workspaceName?: string;
  role: Role;
  plan: Plan;
  actorType: "user" | "agent";
  actorId: string;
  capabilities?: string[];
  /** Server-issued restriction and the tool selected by the MCP adapter. */
  mcpTools?: string[];
  mcpTool?: string;
  systemScope?: string;
};
export type BillingStatus = "active" | "canceled" | "past_due" | "trialing";

export type ProvisionIdentity = { externalId: string; email: string; name: string; workspaceId?: string };

export type SystemRecord = {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
};

export type NodeRecord = { id: string; systemId: string; type: string; title: string; description?: string; position: { x: number; y: number }; portIds: string[] };
export type PipeRecord = { id: string; systemId: string; fromPortId: string; toPortId: string; fromNodeId?: string; toNodeId?: string };
export type CommentRecord = { id: string; systemId: string; authorId: string; body: string; nodeId?: string; createdAt: string };
export type VersionRecord = { id: string; systemId: string; name: string; authorId: string; createdAt: string; snapshot: string };
export type PresenceRecord = { id: string; systemId: string; userId: string; name: string; selectedNodeId?: string; editingTarget?: string; cursor?: { x: number; y: number }; updatedAt: string };

export type SystemBundle = {
  system: SystemRecord;
  nodes: NodeRecord[];
  pipes: PipeRecord[];
  comments: CommentRecord[];
  versions: VersionRecord[];
  presence: PresenceRecord[];
};

export interface UsersRepository {
  provision(identity: ProvisionIdentity): Promise<AppContext>;
  findByEmail(email: string): Promise<{ id: string; email: string; name: string } | null>;
  rename(externalId: string, name: string): Promise<void>;
  /**
   * The Admetos subject this user's account is linked to (Sign in with Admetos, or account linking at
   * a first Admetos sign-in), for the configured issuer; null when unlinked, erased, or Admetos is off.
   */
  admetosSubject(userId: string): Promise<string | null>;
}

export interface WorkspacesRepository {
  getPlan(workspaceId: string): Promise<Plan>;
}

export interface MembershipsRepository {
  authority(workspaceId: string, level: import("@/lib/convex/authority").Authority["level"], userId?: string): Promise<import("@/lib/convex/authority").Authority | null>;
  add(workspaceId: string, userId: string, role: Role): Promise<void>;
  /** Members with their name and email, so people are never shown as ids. */
  list(workspaceId: string): Promise<Array<{ userId: string; role: Role; name?: string; email?: string }>>;
  updateRole(workspaceId: string, userId: string, role: Role): Promise<void>;
  /** Removes a member. The caller enforces who may be removed (src/domain/permissions). */
  remove(workspaceId: string, userId: string): Promise<void>;
  /** All at once: `toUserId` becomes Owner and the workspace's owner, `fromUserId` becomes Admin. */
  transferOwnership(workspaceId: string, fromUserId: string, toUserId: string): Promise<void>;
}

export interface SystemsRepository {
  list(workspaceId: string): Promise<SystemRecord[]>;
  create(input: { workspaceId: string; userId: string; name: string; description: string }): Promise<string>;
  /** The system, archived or not, or null when no system has this id. */
  get(systemId: string): Promise<SystemRecord | null>;
  getBundle(systemId: string): Promise<SystemBundle>;
  /** Which system and workspace a system, node or pipe belongs to; null when it does not exist. */
  ownerOf(ref: { systemId?: string; nodeId?: string; pipeId?: string }): Promise<{ systemId: string; workspaceId: string } | null>;
  archive(systemId: string): Promise<void>;
  restore(systemId: string): Promise<void>;
  update(systemId: string, patch: { name?: string; description?: string }): Promise<void>;
}

export interface GraphRepository {
  /** Which system a node or pipe belongs to, or null when there is none with this id. */
  getNode(nodeId: string): Promise<{ id: string; systemId: string } | null>;
  getPipe(pipeId: string): Promise<{ id: string; systemId: string } | null>;
  addNode(input: { systemId: string; type: string; title: string; description?: string; x: number; y: number }): Promise<string>;
  updateNode(input: { nodeId: string; title?: string; description?: string; position?: { x: number; y: number } }): Promise<void>;
  deleteNode(nodeId: string): Promise<void>;
  addPipe(input: { systemId: string; fromNodeId: string; toNodeId: string }): Promise<string>;
  deletePipe(pipeId: string): Promise<void>;
}

export interface CommentsRepository {
  add(input: { systemId: string; authorId: string; body: string; nodeId?: string }): Promise<void>;
}

export interface VersionsRepository {
  list(systemId: string): Promise<VersionRecord[]>;
  add(input: { systemId: string; authorId: string; name: string; snapshot: string }): Promise<void>;
  get(systemId: string, versionId: string): Promise<VersionRecord | null>;
  restoreSnapshot(systemId: string, snapshot: string): Promise<void>;
}

export interface InvitesRepository {
  add(input: { workspaceId: string; email: string; role: Role; token: string; invitedBy: string; expiresAt: string }): Promise<void>;
  list(workspaceId: string): Promise<Array<{ token: string; email: string; role: Role; status: "pending" | "accepted" | "canceled" | "expired"; expiresAt: string }>>;
  getByToken(token: string): Promise<{ workspaceId: string; token: string; email: string; role: Role; status: "pending" | "accepted" | "canceled" | "expired"; expiresAt: string; invitedBy?: string } | null>;
  /**
   * In one step: refuses with INVITE_INVALID unless the invite is pending, unexpired and addressed
   * to the acceptor's verified email (src/lib/invites/accept.ts), then marks it accepted and adds
   * the membership. Single-use even when two acceptances race.
   */
  accept(token: string, userId: string, acceptor: InviteAcceptor): Promise<void>;
  cancel(token: string): Promise<void>;
}

export interface PresenceRepository {
  upsert(input: { systemId: string; userId: string; sessionId: string; selectedNodeId?: string; editingTarget?: string; cursor?: { x: number; y: number } }): Promise<void>;
  list(systemId: string): Promise<PresenceRecord[]>;
}

export interface EntitlementsRepository {
  getPlan(workspaceId: string): Promise<Plan>;
  getPlanState(workspaceId: string): Promise<{ plan: Plan; status: BillingStatus; externalCustomerId?: string }>;
  /** The Creem customer that pays for the workspace, once a billing event has named one. */
  getBillingCustomerId(workspaceId: string): Promise<string | null>;
  upsertPlanState(input: { workspaceId: string; plan: Plan; status: BillingStatus; externalCustomerId?: string; externalSubscriptionId?: string }): Promise<void>;
  /**
   * Records a billing provider event and applies its plan change in one transaction: a known
   * event id is a duplicate, and an event older than the last one applied to the workspace is
   * stale; neither changes the plan. An event marked `ifCurrentSubscription` that names a
   * subscription other than the workspace's current one is superseded: a cancellation of the
   * subscription a workspace has since replaced does not take its new plan away.
   */
  applyBillingEvent(input: BillingEventInput): Promise<BillingEventOutcome>;
}

export type BillingEventInput = { eventId: string; occurredAt: number; workspaceId: string; plan: Plan; status: BillingStatus; externalCustomerId?: string; externalSubscriptionId?: string; ifCurrentSubscription?: boolean };
export type BillingEventOutcome = "applied" | "duplicate" | "stale" | "superseded" | "unknown_workspace";

export type FeedbackStatus = "new" | "reviewing" | "closed";
export type FeedbackCategory = "bug" | "ux" | "feature_request" | "reliability" | "billing" | "other";
export type FeedbackSeverity = "low" | "medium" | "high";

export interface FeedbackRepository {
  create(input: {
    workspaceId: string;
    createdBy: string;
    actorType: "user" | "agent";
    actorId: string;
    category: FeedbackCategory;
    severity: FeedbackSeverity;
    summary: string;
    details: string;
    page: string;
    systemId?: string;
    userEmail?: string;
  }): Promise<{ id: string }>;
  list(workspaceId: string, filter?: { status?: FeedbackStatus; category?: FeedbackCategory; limit?: number }): Promise<Array<{
    id: string;
    workspaceId: string;
    createdBy: string;
    actorType: "user" | "agent";
    actorId: string;
    category: FeedbackCategory;
    severity: FeedbackSeverity;
    summary: string;
    details: string;
    page: string;
    systemId?: string;
    userEmail?: string;
    status: FeedbackStatus;
    createdAt: string;
    updatedAt: string;
  }>>;
  updateStatus(input: { workspaceId: string; id: string; status: FeedbackStatus; updatedBy: string }): Promise<void>;
}

export type StoredDocument<T = unknown> = { kind: string; id: string; workspaceId: string; refId?: string; data: T; createdAt: string; updatedAt: string };

/**
 * A small typed document store shared by newer features (credentials, runs,
 * connections, triggers, usage). One contract, two backends, so a feature is
 * written once instead of once per backend.
 */
export interface DocumentsRepository {
  /** Recheck the workspace run allowance inside a conditional start commit. */
  atomicRunLimit?: true;
  /** Numeric counters only. Null requests the legacy month reader during backfill. */
  monthlyUsage?(workspaceId: string, month: string): Promise<import("@/domain/usage/counters").UsageCounters | null>;
  /** Check the live screen grant and lease in a single snapshot, even on replay. */
  screenStatus(input: import("@/domain/studio/sweep/read").ScreenRead): Promise<import("@/domain/studio/sweep/read").ScreenHead|null>;
  /** Reads the publisher configuration where events are delivered. */
  eventsReady?(): Promise<boolean>;
  /** Update bounded request counts and the matching transactional outbox together. */
  metrics?(request: import("@/domain/cloud/metrics").MetricRequest): Promise<import("@/domain/cloud/metrics").MetricResult>;
  /** Provider-side atomic execution, when the project needs no child workflow runner. */
  applyProject?(input: import("@/domain/cloud/transaction").DispatchRequest): Promise<import("@/domain/cloud/transaction").DispatchResult>;
  /** Read-only comparison against recent parent projects, without exporting their inputs. */
  compareDecision?(workspaceId: string, version: string): Promise<import("@/domain/cloud/shadow").Shadow | null>;
  /** Production queues page through the role and deadline indexes inside one read transaction. */
  findWork?<T>(input: { workspaceId: string; toolkits?:string[];principal?: string; cursor?: string; role?: string; readOnly: boolean; measurement?: boolean; turn?:boolean; signal?:boolean; timed?:boolean; limit: number; now: number }):
    Promise<{ ready: T[]; due: string[]; more: boolean; cursor?: string }>;
  get<T>(kind: string, id: string): Promise<StoredDocument<T> | null>;
  put<T>(input: { kind: string; id: string; workspaceId: string; refId?: string; data: T }): Promise<StoredDocument<T>>;
  /** One workspace's documents, or every workspace's when a system job says `allWorkspaces` (src/lib/convex/documentScope.ts). */
  list<T>(kind: string, filter: DocumentListScope): Promise<StoredDocument<T>[]>;
  releaseHeaders?(workspaceId: string, ids: string[]): Promise<import("@/lib/convex/authority").ReviewedVersion[]>;
  /** Bounded admission order for a tenant and parent. Updates never move an item. */
  byCreation<T>(kind: string, workspaceId: string, refId: string, limit: number, order: "asc" | "desc"): Promise<StoredDocument<T>[]>;
  /** Bounded, newest-first indexed lookup for activity feeds. */
  recent?<T>(kind: string, workspaceId: string, limit: number, refId?: string, oldest?: boolean): Promise<StoredDocument<T>[]>;
  remove(kind: string, id: string): Promise<void>;
  /**
   * Conditional write, all or nothing: `put` lands only if the stored
   * document's `data.rev` still equals `expectedRev` (-1 means "must not
   * exist yet"); `inserts` are written in the same transaction. A run commit
   * uses it so two agents completing the same step can never both win.
   */
  commit<T>(input: {
    /** Enforce the Free plan limit against the metered start in inserts. */
    freeStart?: true;
    put: { kind: string; id: string; workspaceId: string; refId?: string; data: T; expectedRev: number };
    inserts?: Array<{ kind: string; id: string; workspaceId: string; refId?: string; data: unknown }>;
    /**
     * Admetos events the change publishes, written to the outbox in the same transaction (only
     * when the bus is configured and the put's workspace mirrors an Admetos org).
     */
    events?: RecordChange[];
    /** The parent must still be at the observed revision when this child commits. */
    guard?: import("@/lib/convex/authority").DocumentGuard;
    /** Recheck live access and the workspace switch while committing a project. */
    dispatch?: import("@/domain/cloud/transaction").Principal & { requiresOpen: boolean };
  }): Promise<{ ok: true } | { ok: false; currentRev: number; limit?: "runs" }>;
}

export type AuditRecord = { id: string; actorType: string; actorId: string; action: string; targetType: string; targetId?: string; outcome: string; createdAt: string; systemId?: string; metadata?: string };
export type AuditFilter = { actorType?: "user" | "agent"; actorId?: string; actionPrefix?: string; systemId?: string; transport?: string; outcome?: "success" | "failure"; since?: string; until?: string; limit?: number };
/** Default page size for `audits.page`. */
export const AUDIT_PAGE_SIZE = 100;

export type RepositorySet = {
  documents: DocumentsRepository;
  users: UsersRepository;
  workspaces: WorkspacesRepository;
  memberships: MembershipsRepository;
  systems: SystemsRepository;
  graph: GraphRepository;
  comments: CommentsRepository;
  versions: VersionsRepository;
  invites: InvitesRepository;
  presence: PresenceRepository;
  entitlements: EntitlementsRepository;
  feedback: FeedbackRepository;
  agentTokens: {
    create(input: { workspaceId: string; name: string; capabilities: string[]; mcp?: ToolGrant; systemId?: string; tokenHash: string; tokenPreview: string; createdByUserId: string; expiresAt?: string }): Promise<{ id: string }>;
    list(workspaceId: string): Promise<TokenSummary[]>;
    change(request: GrantRequest): Promise<GrantResult>;
    revoke(id: string): Promise<void>;
    findByHash(tokenHash: string): Promise<GrantState & { id: string; workspaceId: string; name: string; capabilities: string[]; mcp?: ToolGrant; systemId?: string; createdByUserId: string } | null>;
    authenticate(tokenHash: string): Promise<{
      id: string; workspaceId: string; role: Role; capabilities: string[]; mcp?: ToolGrant; systemId?: string; createdByUserId: string;
    } | null>;
  };
  audits: {
    add(input: { actorType: "user" | "agent"; actorId: string; workspaceId: string; action: string; targetType: string; targetId?: string; outcome: "success" | "failure"; metadata?: string; systemId?: string }): Promise<void>;
    /** The newest matching events, up to `limit` (500 when unset). */
    list(workspaceId: string, filter?: AuditFilter): Promise<AuditRecord[]>;
    /** One page of matching events, newest first: `limit` defaults to AUDIT_PAGE_SIZE; pass `nextCursor` back for the next page. */
    page(workspaceId: string, filter?: AuditFilter & { cursor?: string | null }): Promise<{ items: AuditRecord[]; nextCursor: string | null }>;
  };
  idempotency: {
    get(input: { workspaceId: string; actorId: string; route: string; key: string }): Promise<{ requestHash: string; responseJson: string; statusCode: number } | null>;
    put(input: { workspaceId: string; actorId: string; route: string; key: string; requestHash: string; responseJson: string; statusCode: number }): Promise<void>;
  };
  rateLimits: {
    consume(input: { bucket: string; windowSeconds: number; limit: number; now: string; units?: number }): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }>;
  };
  agentBuilder: {
    createSession(input: { workspaceId: string; systemId?: string; title: string; createdBy: string }): Promise<AgentSession>;
    listSessions(input: { workspaceId: string; systemId?: string }): Promise<AgentSession[]>;
    createRun(input: { sessionId: string; workspaceId: string; systemId?: string; userMessageId: string }): Promise<AgentRun>;
    updateRun(input: { runId: string; status: RunStatus; expectedStatus?: RunStatus; startedAt?: string; endedAt?: string; error?: string }): Promise<void>;
    getRun(runId: string): Promise<AgentRun | null>;
    addMessage(input: { sessionId: string; runId?: string; workspaceId: string; systemId?: string; role: "user" | "assistant" | "system"; body: string }): Promise<RunMessage>;
    listMessages(input: { sessionId: string }): Promise<RunMessage[]>;
    addEvent(input: Omit<RunEvent, "id">): Promise<RunEvent>;
    listRunEvents(input: { sessionId?: string; runId?: string }): Promise<RunEvent[]>;
    addProposal(input: Omit<GraphActionProposal, "id">): Promise<GraphActionProposal>;
    listProposals(input: { workspaceId?: string; runId?: string; systemId?: string; status?: GraphActionProposalStatus }): Promise<GraphActionProposal[]>;
    updateProposal(input: { proposalId: string; status: GraphActionProposalStatus; expectedStatus?: GraphActionProposalStatus; appliedAt?: string; reviewDecision?: GraphActionProposal["reviewDecision"]; error?: string }): Promise<void>;
    getProposal(proposalId: string): Promise<GraphActionProposal | null>;
    addAppliedAction(input: Omit<AppliedGraphActionRecord, "id">): Promise<AppliedGraphActionRecord>;
    listAppliedActions(input: { runId?: string; systemId?: string }): Promise<AppliedGraphActionRecord[]>;
    upsertPlan(input: Omit<RunPlan, "id" | "createdAt" | "updatedAt"> & { planId?: string }): Promise<RunPlan>;
    getPlan(runId: string): Promise<RunPlan | null>;
    addToolCall(input: Omit<ToolCallRecord, "id">): Promise<ToolCallRecord>;
    listToolCalls(input: { runId: string }): Promise<ToolCallRecord[]>;
    addApprovalRequest(input: Omit<ApprovalRequest, "id">): Promise<ApprovalRequest>;
    listApprovalRequests(input: { runId?: string; systemId?: string; status?: ApprovalRequest["status"] }): Promise<ApprovalRequest[]>;
    getApprovalRequest(id: string): Promise<ApprovalRequest | null>;
    updateApprovalRequest(input: { requestId: string; status: ApprovalRequest["status"]; expectedStatus?: ApprovalRequest["status"]; decidedAt?: string; decidedBy?: string; decisionNote?: string }): Promise<void>;
    addStageRecord(input: Omit<StageRecord, "id">): Promise<StageRecord>;
    listStageRecords(input: { runId: string }): Promise<StageRecord[]>;
    addPlanRevision(input: Omit<PlanRevision, "id">): Promise<PlanRevision>;
    listPlanRevisions(input: { runId: string }): Promise<PlanRevision[]>;
    addRoleActivity(input: Omit<RoleActivity, "id">): Promise<RoleActivity>;
    listRoleActivities(input: { runId: string }): Promise<RoleActivity[]>;
    addProposalBatch(input: Omit<ProposalBatch, "id">): Promise<ProposalBatch>;
    updateProposalBatch(input: { batchId: string; status: ProposalBatch["status"]; updatedAt?: string; reviewerNote?: string }): Promise<void>;
    listProposalBatches(input: { runId: string }): Promise<ProposalBatch[]>;
    addSubAgentTask(input: Omit<SubAgentTask, "id">): Promise<SubAgentTask>;
    updateSubAgentTask(input: { taskId: string; status: SubAgentTask["status"]; startedAt?: string; completedAt?: string; error?: string }): Promise<void>;
    listSubAgentTasks(input: { runId: string }): Promise<SubAgentTask[]>;
    addSubAgentResult(input: Omit<SubAgentResult, "id">): Promise<SubAgentResult>;
    listSubAgentResults(input: { runId: string }): Promise<SubAgentResult[]>;
    addSkillInvocation(input: Omit<SkillInvocation, "id">): Promise<SkillInvocation>;
    listSkillInvocations(input: { runId: string }): Promise<SkillInvocation[]>;
    addOrchestrationStep(input: Omit<OrchestrationStep, "id">): Promise<OrchestrationStep>;
    listOrchestrationSteps(input: { runId: string }): Promise<OrchestrationStep[]>;
    addReconciliationRecord(input: Omit<ReconciliationRecord, "id">): Promise<ReconciliationRecord>;
    listReconciliationRecords(input: { runId: string }): Promise<ReconciliationRecord[]>;
    addEvaluationRecord(input: Omit<EvaluationRecord, "id">): Promise<EvaluationRecord>;
    listEvaluationRecords(input: { workspaceId: string; systemId?: string; runId?: string; scope?: EvaluationRecord["scope"] }): Promise<EvaluationRecord[]>;
    addStrategyPerformanceRecord(input: Omit<StrategyPerformanceRecord, "id">): Promise<StrategyPerformanceRecord>;
    listStrategyPerformanceRecords(input: { workspaceId: string; systemId?: string; strategyId?: string; runId?: string }): Promise<StrategyPerformanceRecord[]>;
    addSkillPerformanceRecord(input: Omit<SkillPerformanceRecord, "id">): Promise<SkillPerformanceRecord>;
    listSkillPerformanceRecords(input: { workspaceId: string; systemId?: string; runId?: string; skillId?: string }): Promise<SkillPerformanceRecord[]>;
    addPatternPromotionRecord(input: Omit<PatternPromotionRecord, "id">): Promise<PatternPromotionRecord>;
    listPatternPromotionRecords(input: { workspaceId: string; systemId?: string; patternArtifactId?: string }): Promise<PatternPromotionRecord[]>;
    addPatternDemotionRecord(input: Omit<PatternDemotionRecord, "id">): Promise<PatternDemotionRecord>;
    listPatternDemotionRecords(input: { workspaceId: string; systemId?: string; patternArtifactId?: string }): Promise<PatternDemotionRecord[]>;
    addLearningArtifact(input: Omit<LearningArtifact, "id">): Promise<LearningArtifact>;
    listLearningArtifacts(input: { workspaceId: string; systemId?: string; runId?: string }): Promise<LearningArtifact[]>;
    upsertRunReviewer(input: Omit<RunReviewer, "id">): Promise<RunReviewer>;
    listRunReviewers(input: { runId: string }): Promise<RunReviewer[]>;
    upsertSharedRunVisibility(input: Omit<SharedRunVisibilityState, "id">): Promise<SharedRunVisibilityState>;
    listSharedRunVisibility(input: { runId: string }): Promise<SharedRunVisibilityState[]>;
    addReviewThread(input: Omit<ReviewThread, "id">): Promise<ReviewThread>;
    listReviewThreads(input: { runId: string; targetType?: ReviewThread["targetType"]; targetId?: string }): Promise<ReviewThread[]>;
    /** Updates only a thread in `workspaceId`; false when there is none. */
    resolveReviewThread(input: { threadId: string; workspaceId: string; status: "resolved" | "closed"; resolvedBy: string; resolvedAt: string }): Promise<boolean>;
    addReviewComment(input: Omit<ReviewComment, "id">): Promise<ReviewComment>;
    listReviewComments(input: { runId: string; threadId?: string; targetType?: ReviewComment["targetType"]; targetId?: string }): Promise<ReviewComment[]>;
    addReviewDecisionRecord(input: Omit<ReviewDecisionRecord, "id">): Promise<ReviewDecisionRecord>;
    listReviewDecisionRecords(input: { runId: string; approvalRequestId?: string; batchId?: string }): Promise<ReviewDecisionRecord[]>;
    addApprovalParticipantRecord(input: Omit<ApprovalParticipantRecord, "id">): Promise<ApprovalParticipantRecord>;
    listApprovalParticipantRecords(input: { runId: string; approvalRequestId?: string }): Promise<ApprovalParticipantRecord[]>;
    addHandoffRecord(input: Omit<HandoffRecord, "id">): Promise<HandoffRecord>;
    listHandoffRecords(input: { runId: string }): Promise<HandoffRecord[]>;
    /** Updates only a handoff in `workspaceId`; false when there is none. */
    updateHandoffStatus(input: { handoffId: string; workspaceId: string; status: HandoffRecord["status"]; respondedAt?: string }): Promise<boolean>;
    addRevisionRequest(input: Omit<RevisionRequest, "id">): Promise<RevisionRequest>;
    listRevisionRequests(input: { runId: string; status?: RevisionRequest["status"] }): Promise<RevisionRequest[]>;
    updateRevisionRequest(input: { revisionRequestId: string; workspaceId: string; status: RevisionRequest["status"]; resolvedAt?: string }): Promise<void>;
    upsertAgentPolicy(input: Omit<AgentPolicy, "id" | "createdAt" | "updatedAt"> & { expectedUpdatedAt?: string; id?: string; createdAt?: string; updatedAt?: string }): Promise<AgentPolicy>;
    getAgentPolicy(input: { workspaceId: string; systemId?: string }): Promise<AgentPolicy | null>;
    addRunPolicySnapshot(input: Omit<RunPolicySnapshot, "id">): Promise<RunPolicySnapshot>;
    getRunPolicySnapshot(input: { runId: string }): Promise<RunPolicySnapshot | null>;
    addPolicyDecisionRecord(input: Omit<PolicyDecisionRecord, "id">): Promise<PolicyDecisionRecord>;
    listPolicyDecisionRecords(input: { runId: string }): Promise<PolicyDecisionRecord[]>;
    upsertRuntimeUsageRecord(input: Omit<RuntimeUsageRecord, "id" | "createdAt" | "updatedAt"> & { id?: string; createdAt?: string; updatedAt?: string }): Promise<RuntimeUsageRecord>;
    getRuntimeUsageRecord(input: { runId: string }): Promise<RuntimeUsageRecord | null>;
    addEscalationRecord(input: Omit<EscalationRecord, "id">): Promise<EscalationRecord>;
    listEscalationRecords(input: { runId: string }): Promise<EscalationRecord[]>;
  };
  agentMemory: {
    addMemoryEntry(input: Omit<MemoryEntry, "id">): Promise<MemoryEntry>;
    listMemoryEntries(input: { workspaceId: string; systemId?: string; sessionId?: string; runId?: string; status?: MemoryEntry["status"]; type?: MemoryEntry["type"] }): Promise<MemoryEntry[]>;
    updateMemoryEntry(input: { memoryEntryId: string; status?: MemoryEntry["status"]; confidence?: MemoryEntry["confidence"]; updatedAt?: string }): Promise<void>;
    addBuilderStrategy(input: Omit<BuilderStrategy, "id">): Promise<BuilderStrategy>;
    listBuilderStrategies(input: { workspaceId: string; systemId?: string; status?: BuilderStrategy["status"] }): Promise<BuilderStrategy[]>;
    addPatternArtifact(input: Omit<PatternArtifact, "id">): Promise<PatternArtifact>;
    listPatternArtifacts(input: { workspaceId: string; systemId?: string; status?: PatternArtifact["status"]; tag?: string }): Promise<PatternArtifact[]>;
    addReusableSubsystemPattern(input: Omit<ReusableSubsystemPattern, "id">): Promise<ReusableSubsystemPattern>;
    listReusableSubsystemPatterns(input: { workspaceId: string; systemId?: string; subsystemId?: string }): Promise<ReusableSubsystemPattern[]>;
    addDecisionRecord(input: Omit<DecisionRecord, "id">): Promise<DecisionRecord>;
    listDecisionRecords(input: { workspaceId: string; systemId?: string; runId?: string }): Promise<DecisionRecord[]>;
    addSessionContinuationRef(input: Omit<SessionContinuationRef, "id">): Promise<SessionContinuationRef>;
    listSessionContinuationRefs(input: { workspaceId: string; systemId: string; runId?: string }): Promise<SessionContinuationRef[]>;
  };
};
