// @vitest-environment node
import { expect, it } from "vitest";
import { z } from "zod";
import { RequestIssue } from "@/domain/request-issue";
import { AccessDenied } from "@/domain/permissions";
import { RunError } from "@/domain/runs/engine";
import { apiError, HttpError } from "@/lib/api/errors";
import { workflowError } from "@/lib/api/workflow";
import { classify } from "@/lib/cloud/monitoring";
import { restErrorResponse } from "@/lib/protocol/errors";

const marker = "private-tenant-fixture-do-not-display";

it("keeps provider exceptions, input values and diagnostic objects inside the service", async () => {
  const invalid = z.strictObject({ count: z.number().int() }).safeParse({ [marker]: "extra" }).error!;
  for (const thrown of [new Error(marker), new TypeError(marker), new SyntaxError(marker), invalid, marker,
    { message: { [marker]: true } }, new Error("provider error", { cause: new Error(marker) })]) {
    expect(JSON.stringify(restErrorResponse(thrown, "request"))).not.toContain(marker);
    for (const response of [apiError(thrown), workflowError(thrown), apiError(thrown, 403), apiError(thrown, 404)]) {
      const body = await response.json();
      expect(body.ok).toBe(false);
      expect(JSON.stringify(body)).not.toContain(marker);
      expect(body).not.toHaveProperty("stack");
      expect(body).not.toHaveProperty("cause");
    }
  }
  expect(workflowError(new Error(marker)).status).toBe(500);
  expect(apiError(new Error(marker)).status).toBe(500);
  expect(apiError(invalid).status).toBe(400);
  expect(classify(new Error(marker))).toBe("errors");
  expect(classify(invalid)).toBe("invalid");
});

it("keeps intentional client guidance, refusal status and retry guidance distinct", async () => {
  const input = new RequestIssue("Choose a workflow.");
  expect(await workflowError(input).json()).toEqual({ ok: false, error: "bad_request", message: input.message });
  expect(await apiError(input).json()).toMatchObject({ error: input.message, code: "bad_request" });
  expect(classify(input)).toBe("invalid");
  expect(workflowError(new RunError("conflict", "Refresh.")).status).toBe(409);
  const wait = new HttpError(429, "rate_limited", "Try again later.", { retryAfterSeconds: 16 });
  for (const handler of [workflowError, apiError]) {
    expect(handler(wait).status).toBe(429);
    expect(await handler(wait).json()).toMatchObject({ retryAfterSeconds: 16 });
    expect(handler(new AccessDenied("workflows.view")).status).toBe(403);
    expect(handler(new RequestIssue("Unavailable.", 503)).status).toBe(503);
  }
});

it("rejects self-attributed feedback and unbounded records before dispatch", async () => {
  const { feedbackInput } = await import("@/domain/validation/feedback");
  const valid = { category: "bug", severity: "high", summary: "The run stopped." };
  expect(feedbackInput.parse(valid)).toEqual(valid);
  for (const patch of [{ userEmail: marker }, { workspaceId: marker }, { summary: "x".repeat(2100) }, { systemId: "bad id" }]) {
    const result = feedbackInput.safeParse({ ...valid, ...patch });
    expect(result.success).toBe(false);
    const response = apiError(result.error);
    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain(marker);
  }
  expect(classify(new RequestIssue("agent_state_changed", 409))).toBe("conflicts");
  expect(classify(new RequestIssue("approver_role_not_permitted", 403))).toBe("denied");
});
