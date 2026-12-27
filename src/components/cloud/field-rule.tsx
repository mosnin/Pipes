"use client";

import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { decide, ruleSchema, ruleIssue, type Decision, type Rule } from "@/domain/cloud/rule";
import type { Plan, Task } from "@/domain/cloud/plan";
import { Action, InputGroup } from "./ui";

const labels = {
  eq: "Equals", ne: "Does not equal", lt: "Less than", lte: "At most", gt: "Greater than",
  gte: "At least", contains: "Contains", startsWith: "Starts with", endsWith: "Ends with"
};
const options = (keys: Rule["op"][]) => keys.map((value) => ({ value, label: labels[value] }));
export const thresholdOps = options(["gte", "gt", "lte", "lt"]);
const numberOps = options(["gte", "gt", "lte", "lt", "eq", "ne"]);
const textOps = options(["eq", "ne", "contains", "startsWith", "endsWith"]);
const booleanOps = options(["eq", "ne"]);
const types = [{ value: "number", label: "Whole number" }, { value: "string", label: "Text" }, { value: "boolean", label: "True or false" }];
const booleanValues = [{ value: "true", label: "True" }, { value: "false", label: "False" }];

export const compareField = (): Partial<Task> => ({
  kind: "rule", role: "Fabric1", rule: { field: "amount", op: "gte", value: 100 },
  costMicros: 0, failureRate: 0, durationMs: 1, voteLimit: undefined, priorityMs: undefined,
  skills: [], workflowId: undefined, effect: "read"
});

function example(rule: Rule) {
  if (!rule.field) return String(rule.value);
  const data = rule.field.split(".").reduceRight<unknown>((child, key) => ({ [key]: child }), rule.value);
  return JSON.stringify(data);
}

export function shortRule(rule: Rule) {
  const symbols = { gte: "≥", gt: ">", lte: "≤", lt: "<", eq: "=", ne: "≠" };
  const op = rule.op in symbols ? symbols[rule.op as keyof typeof symbols] : labels[rule.op].toLowerCase();
  return [rule.field || "Value", op, JSON.stringify(rule.value)].join(" ");
}

export function sampleRoute(task: Task | undefined, input?: string) {
  if (!task?.rule || input == null || !task.routes) return;
  const chosen = decide(task.rule, input);
  if ("matches" in chosen) return { task: task.id, route: task.routes[chosen.matches ? 0 : 1] };
}

export type SampleInput = { input?: string; setInput: (value?: string) => void };

export function describeRule(rule: Rule, routes: string[]) {
  return (rule.field || "Value") + " " + labels[rule.op].toLowerCase() + " " + JSON.stringify(rule.value) +
    " → " + routes[0] + ". Otherwise → " + routes[1] + ".";
}
function result(decision: Decision, routes: string[]) {
  if ("matches" in decision) return "Selected route · " + routes[decision.matches ? 0 : 1];
  return "Stopped · " + ({
    missing_field: "Missing field", wrong_type: "The value has the wrong type", invalid_json: "Check the JSON and numbers",
    missing_source: "Source unavailable"
  }[decision.error]);
}

export function FieldRule({ task, rule, plan, update, input, setInput }: SampleInput & {
  task?: Task; rule: Rule; plan?: Plan; update: (value: Rule) => void;
}) {
  const data = input ?? example(rule);
  const kind = typeof rule.value;
  const routes = task?.routes ?? ["accept", "revise"];
  const choices = task && plan ? plan.tasks.filter((t) => task.needs.includes(t.id) && !task.waitOnly?.includes(t.id) && !task.merge?.includes(t.id)) : [];
  const change = (patch: Partial<Rule>) => update({ ...rule, ...patch });
  const valid = ruleSchema.safeParse(rule).success && !ruleIssue(rule);
  return <>
    {choices.length ? <InputGroup label="Read from">
      <Select size="sm" aria-label="Read from" value={rule.source ?? "$input"} onValueChange={(key) => change({ source: key === "$input" ? undefined : key })}
        options={[{ value: "$input", label: "Project input" }, ...choices.map((t) => ({ value: t.id, label: t.title }))]} />
    </InputGroup> : null}
    <InputGroup label={!task ? "Review field" : choices.length ? "Field" : "Project input field"} description="Use a path like order.amount or items.0.price. Leave blank for the whole value.">
      <Input density="compact" maxLength={192} autoComplete="off" value={rule.field ?? ""} placeholder="order.amount"
        onChange={(e) => change({ field: e.target.value })} />
    </InputGroup>
    <div className="cloud-duo">
    <InputGroup label="Value type">
      <Select size="sm" aria-label="Value type" value={kind} options={types} onValueChange={(value) => {
        if (value !== kind) change({ op: "eq", value: value === "boolean" ? true : value === "string" ? String(rule.value) : 0 });
      }} />
    </InputGroup>
    <InputGroup label="Comparison">
      <Select size="sm" aria-label="Comparison" value={rule.op} options={kind === "boolean" ? booleanOps : kind === "number" ? numberOps : textOps}
        onValueChange={(op) => change({ op: op as Rule["op"] })} />
    </InputGroup>
    </div>
    <InputGroup label="Compare with" description={"Match → " + routes[0] + " · Otherwise → " + routes[1]}>
      {kind === "boolean" ? <Select size="sm" aria-label="Compare with" value={String(rule.value)} options={booleanValues}
        onValueChange={(v) => change({ value: v === "true" })} />
        : kind === "number" ? <Input type="number" density="compact" step={1} value={Number.isFinite(rule.value) ? String(rule.value) : ""}
          onChange={(e) => change({ value: e.target.valueAsNumber })} />
        : <Input density="compact" maxLength={320} value={String(rule.value)} onChange={(e) => change({ value: e.target.value })} />}
    </InputGroup>
    <InputGroup label="Try an input" description="Test locally. A missing field or wrong type stops the project.">
      <Textarea density="compact" rows={2} maxLength={!task || rule.source ? 2048 : 16384} spellCheck={false}
        value={data} onChange={(e) => setInput(e.target.value)} />
    </InputGroup>
    <div className="cloud-actions">
      <span role="status">{valid ? result(decide(rule, data), routes) : "Check the field and comparison value."}</span>
      {input != null && <Action onClick={() => setInput(undefined)}>Reset example</Action>}
    </div>
  </>;
}

export function ProjectRules({ plan, input, onExample }: { plan: Plan; input: string; onExample: (input: string) => void }) {
  const rules = plan.tasks.filter((t) => t.rule && !t.rule.source);
  if (!rules.length) return null;
  const first = rules[0].rule!;
  return <div className="cloud-form">
    {rules.slice(0, 4).map((t) => <div key={t.id}>
      <small>{t.title}</small>
      <p>{describeRule(t.rule!, t.routes!)}</p>
      {!t.needs.length && input && <small role="status">{result(decide(t.rule!, input), t.routes!)}</small>}
    </div>)}
    {rules.length > 4 && <small>{rules.length - 4} more field rules in the graph</small>}
    {!input && rules.length === 1 && <div><Action onClick={() => onExample(example(first))}>Use example input</Action></div>}
  </div>;
}
