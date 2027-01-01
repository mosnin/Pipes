import { z } from "zod";

// Shared by the request boundary and the command service. No caller-supplied
// workspace, actor or email fields are accepted.
export const feedbackStatus = z.enum(["new", "reviewing", "closed"]);
export const feedbackSystemId = z.string().regex(/^[a-zA-Z0-9_-]{3,80}$/);
export const feedbackCategory = z.enum(["bug", "ux", "feature_request", "reliability", "billing", "other"]);
export const feedbackSeverity = z.enum(["low", "medium", "high"]);
export const feedbackInput = z.strictObject({
  category: feedbackCategory, severity: feedbackSeverity,
  summary: z.string().max(2000), details: z.string().optional(),
  page: z.string().optional(), systemId: feedbackSystemId.optional()
});
export const feedbackChange = z.strictObject({ id: feedbackSystemId, status: feedbackStatus });
