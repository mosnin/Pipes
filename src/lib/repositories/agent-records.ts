import { api } from "../../../convex/_generated/api";
import type { AgentRecordKind } from "../../../convex/agentRecords";
import { getConvexHttpClient } from "@/lib/convex/httpClient";
import type { RepositorySet } from "./contracts";

type Keys = { workspaceId?: string; systemId?: string; runId?: string };
type Methods =
  | "addEvaluationRecord" | "listEvaluationRecords"
  | "addStrategyPerformanceRecord" | "listStrategyPerformanceRecords"
  | "addSkillPerformanceRecord" | "listSkillPerformanceRecords"
  | "addPatternPromotionRecord" | "listPatternPromotionRecords"
  | "addPatternDemotionRecord" | "listPatternDemotionRecords"
  | "addLearningArtifact" | "listLearningArtifacts"
  | "upsertRunReviewer" | "listRunReviewers"
  | "upsertSharedRunVisibility" | "listSharedRunVisibility"
  | "addReviewThread" | "listReviewThreads"
  | "addReviewComment" | "listReviewComments"
  | "addReviewDecisionRecord" | "listReviewDecisionRecords"
  | "addApprovalParticipantRecord" | "listApprovalParticipantRecords"
  | "addHandoffRecord" | "listHandoffRecords"
  | "addRevisionRequest" | "listRevisionRequests"
  | "upsertAgentPolicy" | "getAgentPolicy"
  | "addRunPolicySnapshot" | "getRunPolicySnapshot"
  | "addPolicyDecisionRecord" | "listPolicyDecisionRecords"
  | "upsertRuntimeUsageRecord" | "getRuntimeUsageRecord"
  | "addEscalationRecord" | "listEscalationRecords"
  | "resolveReviewThread" | "updateHandoffStatus" | "updateRevisionRequest";

// One server-only transport for builder evidence. Domain validation and ownership
// checks live together in the guarded Convex handlers.
export function agentRecords(): Pick<RepositorySet["agentBuilder"], Methods> {
  function add<T>(kind: AgentRecordKind, input: Required<Pick<Keys, "workspaceId">> & Keys): Promise<T> {
    const { workspaceId, systemId, runId } = input;
    return getConvexHttpClient().mutation(api.agentRecords.write, { kind, workspaceId, systemId, runId, input });
  }
  function list<T>(kind: AgentRecordKind, input: Keys): Promise<T[]> {
    const { workspaceId, systemId, runId, ...filters } = input;
    return getConvexHttpClient().query(api.agentRecords.read, { kind, workspaceId, runId, systemId, filters });
  }
  async function one<T>(kind: AgentRecordKind, input: Keys): Promise<T | null> {
    return (await list<T>(kind, input))[0] ?? null;
  }
  return {
    addEvaluationRecord: (input) => add("evaluation", input),
    listEvaluationRecords: (input) => list("evaluation", input),
    addStrategyPerformanceRecord: (input) => add("strategy", input),
    listStrategyPerformanceRecords: (input) => list("strategy", input),
    addSkillPerformanceRecord: (input) => add("skill", input),
    listSkillPerformanceRecords: (input) => list("skill", input),
    addPatternPromotionRecord: (input) => add("promotion", input),
    listPatternPromotionRecords: (input) => list("promotion", input),
    addPatternDemotionRecord: (input) => add("demotion", input),
    listPatternDemotionRecords: (input) => list("demotion", input),
    addLearningArtifact: (input) => add("lesson", input),
    listLearningArtifacts: (input) => list("lesson", input),
    upsertRunReviewer: (input) => add("reviewer", input),
    listRunReviewers: (input) => list("reviewer", input),
    upsertSharedRunVisibility: (input) => add("visibility", input),
    listSharedRunVisibility: (input) => list("visibility", input),
    addReviewThread: (input) => add("thread", input),
    listReviewThreads: (input) => list("thread", input),
    addReviewComment: (input) => add("comment", input),
    listReviewComments: (input) => list("comment", input),
    addReviewDecisionRecord: (input) => add("decision", input),
    listReviewDecisionRecords: (input) => list("decision", input),
    addApprovalParticipantRecord: (input) => add("participant", input),
    listApprovalParticipantRecords: (input) => list("participant", input),
    addHandoffRecord: (input) => add("handoff", input),
    listHandoffRecords: (input) => list("handoff", input),
    addRevisionRequest: (input) => add("revision", input),
    listRevisionRequests: (input) => list("revision", input),
    upsertAgentPolicy: (input) => add("policy", input),
    getAgentPolicy: (input) => one("policy", input),
    addRunPolicySnapshot: (input) => add("snapshot", input),
    getRunPolicySnapshot: (input) => one("snapshot", input),
    addPolicyDecisionRecord: (input) => add("policyDecision", input),
    listPolicyDecisionRecords: (input) => list("policyDecision", input),
    upsertRuntimeUsageRecord: (input) => add("usage", input),
    getRuntimeUsageRecord: (input) => one("usage", input),
    addEscalationRecord: (input) => add("escalation", input),
    listEscalationRecords: (input) => list("escalation", input),
    resolveReviewThread: (input) => getConvexHttpClient().mutation(api.agentRecords.change, {
      workspaceId: input.workspaceId, kind: "thread", id: input.threadId, status: input.status, actor: input.resolvedBy, at: input.resolvedAt
    }),
    updateHandoffStatus: (input) => getConvexHttpClient().mutation(api.agentRecords.change, {
      workspaceId: input.workspaceId, kind: "handoff", id: input.handoffId, status: input.status, at: input.respondedAt
    }),
    async updateRevisionRequest(input) {
      const changed = await getConvexHttpClient().mutation(api.agentRecords.change, {
        workspaceId: input.workspaceId, kind: "revision", id: input.revisionRequestId, status: input.status, at: input.resolvedAt
      });
      if (!changed) throw new Error("Revision request not found.");
    }
  };
}
