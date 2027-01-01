import type { TokenSummary } from "@/domain/permissions/grants";
import type { MembershipMarkRow } from "@/lib/admetos/membership";
import fs from "node:fs";
import path from "node:path";
import { sampleData } from "@/lib/convex/mockData";
import type { Node, Pipe, Plan, Role } from "@/domain/pipes_schema_v1/schema";
import type { FeedbackCategory, FeedbackSeverity, FeedbackStatus } from "@/lib/repositories/contracts";
import type { AgentRun, AgentSession, ApprovalRequest, RunEvent, RunMessage, RunPlan, ToolCallRecord } from "@/domain/agent_builder/model";
import type { AppliedGraphActionRecord, GraphActionProposal } from "@/domain/agent_builder/actions";
import type { PlanRevision, ProposalBatch, RoleActivity, StageRecord } from "@/domain/agent_builder/staged";
import type { OrchestrationStep, ReconciliationRecord, SkillInvocation, SubAgentResult, SubAgentTask } from "@/domain/agent_builder/sub_agents";
import type { BuilderStrategy, DecisionRecord, MemoryEntry, PatternArtifact, ReusableSubsystemPattern, SessionContinuationRef } from "@/domain/agent_builder/memory";
import type { EvaluationRecord, LearningArtifact, PatternDemotionRecord, PatternPromotionRecord, SkillPerformanceRecord, StrategyPerformanceRecord } from "@/domain/agent_builder/evaluation";
import type { ApprovalParticipantRecord, HandoffRecord, ReviewComment, ReviewDecisionRecord, ReviewThread, RevisionRequest, RunReviewer, SharedRunVisibilityState } from "@/domain/agent_builder/collaboration";
import type { AgentBlockRow, SessionRow } from "@/lib/admetos/core";
import type { OutboxRow } from "@/lib/admetos/outbox";
import type { AgentPolicy, EscalationRecord, PolicyDecisionRecord, RunPolicySnapshot, RuntimeUsageRecord } from "@/domain/agent_builder/policy";

/** This local store creates its data at runtime. A deployment must never
 * bundle the developer's database or follow a machine-specific test path. */
const dbFile = () => process.env.PIPES_MOCK_DB_FILE || path.join(process.cwd(), ".pipes-db.json");

type Membership = {
  id: string;
  workspaceId: string;
  userId: string;
  role: Role;
  createdAt: string;
};

type PersistedSystem = {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
  isFavorite?: boolean;
};

type CommentRecord = {
  id: string;
  systemId: string;
  authorId: string;
  body: string;
  nodeId?: string;
  createdAt: string;
};

type VersionRecord = {
  id: string;
  systemId: string;
  name: string;
  authorId: string;
  createdAt: string;
  snapshot: string;
};

type PresenceRecord = {
  id: string;
  systemId: string;
  userId: string;
  name: string;
  selectedNodeId?: string;
  updatedAt: string;
};

type DbShape = {
  users: Array<{ id: string; externalId: string; email: string; name: string; createdAt: string }>;
  /** `admetosEndedAt`: Pipes was removed from the org, or the org deleted, and nobody has signed in through it since. */
  workspaces: Array<{ id: string; ownerId: string; name: string; slug: string; plan: Plan; createdAt: string; admetosOrgId?: string; admetosEndedAt?: number }>;
  memberships: Membership[];
  systems: PersistedSystem[];
  nodes: Node[];
  pipes: Pipe[];
  comments: CommentRecord[];
  versions: VersionRecord[];
  invites: Array<{ id: string; workspaceId: string; email: string; role: Role; token: string; status: "pending" | "accepted" | "canceled" | "expired"; createdAt: string; expiresAt: string; invitedBy?: string; acceptedBy?: string; acceptedAt?: string; canceledAt?: string }>;
  presence: PresenceRecord[];
  planState: Array<{ workspaceId: string; plan: Plan; status: "active" | "canceled" | "past_due" | "trialing"; updatedAt: string; externalCustomerId?: string; externalSubscriptionId?: string; lastEventAt?: number }>;
  /** Billing provider events seen, by event id, so a redelivery changes nothing. */
  billingEvents: Array<{ eventId: string; workspaceId: string; occurredAt: number; outcome: "applied" | "stale" | "superseded"; receivedAt: string }>;
  agentTokens: Array<TokenSummary & { workspaceId: string; tokenHash: string }>;
  audits: Array<{ id: string; actorType: "user" | "agent" | "system"; actorId: string; workspaceId: string; action: string; targetType: string; targetId?: string; outcome: "success" | "failure"; metadata?: string; systemId?: string; createdAt: string }>;
  idempotency: Array<{ id: string; workspaceId: string; actorId: string; route: string; key: string; requestHash: string; responseJson: string; statusCode: number; createdAt: string }>;
  rateLimits: Array<{ id: string; bucket: string; windowStart: string; count: number; updatedAt: string }>;
  documents: Array<{ kind: string; id: string; workspaceId: string; refId?: string; data: unknown; createdAt: string; updatedAt: string }>;
  feedback: Array<{ id: string; workspaceId: string; createdBy: string; actorType: "user" | "agent"; actorId: string; category: FeedbackCategory; severity: FeedbackSeverity; summary: string; details: string; page: string; systemId?: string; userEmail?: string; status: FeedbackStatus; createdAt: string; updatedAt: string }>;
  agentSessions: AgentSession[];
  agentRuns: AgentRun[];
  runMessages: RunMessage[];
  runEvents: RunEvent[];
  graphActionProposals: GraphActionProposal[];
  appliedGraphActions: AppliedGraphActionRecord[];
  runPlans: RunPlan[];
  toolCalls: ToolCallRecord[];
  approvalRequests: ApprovalRequest[];
  stageRecords: StageRecord[];
  planRevisions: PlanRevision[];
  roleActivities: RoleActivity[];
  proposalBatches: ProposalBatch[];
  subAgentTasks: SubAgentTask[];
  subAgentResults: SubAgentResult[];
  skillInvocations: SkillInvocation[];
  orchestrationSteps: OrchestrationStep[];
  reconciliationRecords: ReconciliationRecord[];
  memoryEntries: MemoryEntry[];
  builderStrategies: BuilderStrategy[];
  patternArtifacts: PatternArtifact[];
  reusableSubsystemPatterns: ReusableSubsystemPattern[];
  decisionRecords: DecisionRecord[];
  sessionContinuationRefs: SessionContinuationRef[];
  evaluationRecords: EvaluationRecord[];
  strategyPerformanceRecords: StrategyPerformanceRecord[];
  skillPerformanceRecords: SkillPerformanceRecord[];
  patternPromotionRecords: PatternPromotionRecord[];
  patternDemotionRecords: PatternDemotionRecord[];
  learningArtifacts: LearningArtifact[];
  runReviewers: RunReviewer[];
  sharedRunVisibility: SharedRunVisibilityState[];
  reviewThreads: ReviewThread[];
  reviewComments: ReviewComment[];
  reviewDecisionRecords: ReviewDecisionRecord[];
  approvalParticipantRecords: ApprovalParticipantRecord[];
  handoffRecords: HandoffRecord[];
  revisionRequests: RevisionRequest[];
  agentPolicies: AgentPolicy[];
  runPolicySnapshots: RunPolicySnapshot[];
  policyDecisionRecords: PolicyDecisionRecord[];
  runtimeUsageRecords: RuntimeUsageRecord[];
  escalationRecords: EscalationRecord[];
  admetosIdentities: AdmetosIdentityRow[];
  admetosSessions: SessionRow[];
  admetosLogoutJtis: Array<{ issuer: string; jti: string; expiresAt: number }>;
  /** Bus subscriptions per org, the signing secret sealed (src/lib/admetos/subscriptions.ts). */
  admetosSubscriptions: AdmetosSubscriptionRow[];
  /** (org, event id) of every bus delivery applied, so a redelivery changes nothing. */
  admetosInboundEvents: Array<{ orgId: string; eventId: string; type: string; receivedAt: number }>;
  /** Admetos agents whose tokens for an org are refused (agent.revoked, Govern's agent events). */
  admetosAgentBlocks: AgentBlockRow[];
  /** The newest Accounts membership version applied per (issuer, org, person) (src/lib/admetos/membership.ts). */
  admetosMembershipMarks: MembershipMarkRow[];
  /** Events written with the change they announce, until the bus has them (src/lib/admetos/outbox.ts). */
  admetosOutbox: OutboxRow[];
};

export type AdmetosSubscriptionRow = { orgId: string; subscriptionId: string; filter: string; endpoint: string; sealedSecret: string; createdAt: number };

/** `erasedAt`: person.erased named the subject; they are never signed in again. */
type AdmetosIdentityRow = { issuer: string; subject: string; externalId: string; createdAt: number; erasedAt?: number };

const createId = (prefix: string) => `${prefix}_${Math.random().toString(36).slice(2, 10)}`;

function seed(): DbShape {
  const system = sampleData.systems[0];
  return {
    users: [{ id: "usr_1", externalId: "mock|usr_1", email: "owner@pipes.local", name: "Alex Rivera", createdAt: new Date().toISOString() }],
    workspaces: [{ id: "wks_1", ownerId: "usr_1", name: "Pipes Lab", slug: "pipes-lab", plan: "Pro", createdAt: new Date().toISOString() }],
    memberships: [{ id: "mem_1", workspaceId: "wks_1", userId: "usr_1", role: "Owner", createdAt: new Date().toISOString() }],
    systems: [{
      id: system.id,
      workspaceId: system.workspaceId,
      name: system.name,
      description: system.description,
      createdBy: system.createdBy,
      createdAt: system.createdAt,
      updatedAt: system.updatedAt
    }],
    nodes: sampleData.nodes,
    pipes: sampleData.pipes,
    comments: sampleData.comments.map((c) => ({ id: c.id, systemId: c.systemId, authorId: c.authorId, body: c.body, nodeId: c.targets[0]?.id, createdAt: c.createdAt })),
    versions: [],
    invites: [],
    presence: [],
    planState: [{ workspaceId: "wks_1", plan: "Pro", status: "active", updatedAt: new Date().toISOString() }],
    billingEvents: [],
    agentTokens: [],
    audits: [],
    idempotency: [],
    rateLimits: [],
    documents: [],
    feedback: [],
    agentSessions: [],
    agentRuns: [],
    runMessages: [],
    runEvents: [],
    graphActionProposals: [],
    appliedGraphActions: [],
    runPlans: [],
    toolCalls: [],
    approvalRequests: [],
    stageRecords: [],
    planRevisions: [],
    roleActivities: [],
    proposalBatches: [],
    subAgentTasks: [],
    subAgentResults: [],
    skillInvocations: [],
    orchestrationSteps: [],
    reconciliationRecords: [],
    memoryEntries: [],
    builderStrategies: [],
    patternArtifacts: [],
    reusableSubsystemPatterns: [],
    decisionRecords: [],
    sessionContinuationRefs: [],
    evaluationRecords: [],
    strategyPerformanceRecords: [],
    skillPerformanceRecords: [],
    patternPromotionRecords: [],
    patternDemotionRecords: [],
    learningArtifacts: [],
    runReviewers: [],
    sharedRunVisibility: [],
    reviewThreads: [],
    reviewComments: [],
    reviewDecisionRecords: [],
    approvalParticipantRecords: [],
    handoffRecords: [],
    revisionRequests: [],
    agentPolicies: [],
    runPolicySnapshots: [],
    policyDecisionRecords: [],
    runtimeUsageRecords: [],
    escalationRecords: [],
    admetosIdentities: [],
    admetosSessions: [],
    admetosLogoutJtis: [],
    admetosSubscriptions: [],
    admetosInboundEvents: [],
    admetosAgentBlocks: [],
    admetosMembershipMarks: [],
    admetosOutbox: []
  };
}

function readDb(): DbShape {
  if (!fs.existsSync(/* turbopackIgnore: true */ dbFile())) {
    const initial = seed();
    fs.writeFileSync(dbFile(), JSON.stringify(initial, null, 2));
    return initial;
  }
  const parsed = JSON.parse(fs.readFileSync(/* turbopackIgnore: true */ dbFile(), "utf8")) as Partial<DbShape>;
  return {
    ...(seed() as DbShape),
    ...parsed,
    agentSessions: parsed.agentSessions ?? [],
    agentRuns: parsed.agentRuns ?? [],
    runMessages: parsed.runMessages ?? [],
    runEvents: parsed.runEvents ?? [],
    graphActionProposals: parsed.graphActionProposals ?? [],
    appliedGraphActions: parsed.appliedGraphActions ?? [],
    runPlans: parsed.runPlans ?? [],
    toolCalls: parsed.toolCalls ?? [],
    approvalRequests: parsed.approvalRequests ?? [],
    stageRecords: parsed.stageRecords ?? [],
    planRevisions: parsed.planRevisions ?? [],
    roleActivities: parsed.roleActivities ?? [],
    proposalBatches: parsed.proposalBatches ?? [],
    subAgentTasks: parsed.subAgentTasks ?? [],
    subAgentResults: parsed.subAgentResults ?? [],
    skillInvocations: parsed.skillInvocations ?? [],
    orchestrationSteps: parsed.orchestrationSteps ?? [],
    reconciliationRecords: parsed.reconciliationRecords ?? [],
    memoryEntries: parsed.memoryEntries ?? [],
    builderStrategies: parsed.builderStrategies ?? [],
    patternArtifacts: parsed.patternArtifacts ?? [],
    reusableSubsystemPatterns: parsed.reusableSubsystemPatterns ?? [],
    decisionRecords: parsed.decisionRecords ?? [],
    sessionContinuationRefs: parsed.sessionContinuationRefs ?? [],
    evaluationRecords: parsed.evaluationRecords ?? [],
    strategyPerformanceRecords: parsed.strategyPerformanceRecords ?? [],
    skillPerformanceRecords: parsed.skillPerformanceRecords ?? [],
    patternPromotionRecords: parsed.patternPromotionRecords ?? [],
    patternDemotionRecords: parsed.patternDemotionRecords ?? [],
    learningArtifacts: parsed.learningArtifacts ?? [],
    runReviewers: parsed.runReviewers ?? [],
    sharedRunVisibility: parsed.sharedRunVisibility ?? [],
    reviewThreads: parsed.reviewThreads ?? [],
    reviewComments: parsed.reviewComments ?? [],
    reviewDecisionRecords: parsed.reviewDecisionRecords ?? [],
    approvalParticipantRecords: parsed.approvalParticipantRecords ?? [],
    handoffRecords: parsed.handoffRecords ?? [],
    revisionRequests: parsed.revisionRequests ?? [],
    agentPolicies: parsed.agentPolicies ?? [],
    runPolicySnapshots: parsed.runPolicySnapshots ?? [],
    policyDecisionRecords: parsed.policyDecisionRecords ?? [],
    runtimeUsageRecords: parsed.runtimeUsageRecords ?? [],
    escalationRecords: parsed.escalationRecords ?? [],
    admetosIdentities: parsed.admetosIdentities ?? [],
    admetosSessions: parsed.admetosSessions ?? [],
    admetosLogoutJtis: parsed.admetosLogoutJtis ?? [],
    admetosSubscriptions: parsed.admetosSubscriptions ?? [],
    admetosInboundEvents: parsed.admetosInboundEvents ?? [],
    admetosAgentBlocks: parsed.admetosAgentBlocks ?? [],
    admetosMembershipMarks: parsed.admetosMembershipMarks ?? [],
    admetosOutbox: parsed.admetosOutbox ?? []
  };
}

function writeDb(data: DbShape) {
  fs.writeFileSync(dbFile(), JSON.stringify(data, null, 2));
}

export const store = {
  readDb,
  writeDb,
  createId
};

export type { DbShape, Membership, PersistedSystem, CommentRecord, VersionRecord, PresenceRecord };
