import { examples, type PlanInput } from "@/domain/cloud/plan";
import { thresholdInput, type Thresholds } from "@/domain/cloud/threshold-study";

const invoice = examples["Invoice policy"];
export const invoicePlan: PlanInput = {
  name: "Invoice review",
  goal: invoice.goal,
  tasks: [
    { id: "threshold", title: "Check invoice amount", routes: ["review", "standard"], role: "Analyst",
      instructions: "Classify the invoice for manual review or standard checks.", costMicros: 1500, durationMs: 7000, failureRate: 0 },
    ...invoice.tasks.slice(1).map((task) => task.when ? { ...task, waitOnly: ["threshold"] } : task)
  ]
};
export const invoiceThresholds: Thresholds = { field: "amount", op: "gte", values: [800, 1000, 1200] };
export const invoiceCases = Array.from({ length: 24 }, (_, i) => {
  const amount = 400 + (i * 5 % 24) * 50;
  return { input: JSON.stringify({ amount }), expected: amount >= 1000 ? "review" : "standard" };
});

// Deliberately imperfect local classifier. It never reads a registered answer.
export function invoiceChoice(input: string) {
  const amount = thresholdInput(invoiceThresholds, input);
  return amount === undefined || amount >= 1100 ? "review" : "standard";
}
