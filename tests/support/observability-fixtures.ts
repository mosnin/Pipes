/**
 * Trace exports for the source tests. Every id, name and value is invented;
 * the prompt and output strings are planted so a test can show they never
 * reach storage.
 */

export const PLANTED_PROMPT = "PLANTED-PROMPT summarise the quarterly numbers";
export const PLANTED_OUTPUT = "PLANTED-OUTPUT the numbers went up";

const ns = (iso: string) => (BigInt(Date.parse(iso)) * 1_000_000n).toString();

/** An OTLP JSON export request: one agent span, a model call under it, and a failed tool call. */
export const OTLP_REQUEST = {
  resourceSpans: [
    {
      resource: { attributes: [{ key: "service.name", value: { stringValue: "example-agent" } }, { key: "pipes.system.id", value: { stringValue: "SYSTEM" } }] },
      scopeSpans: [
        {
          scope: { name: "example" },
          spans: [
            {
              traceId: "0af7651916cd43dd8448eb211c80319c",
              spanId: "b7ad6b7169203331",
              name: "triage",
              startTimeUnixNano: ns("2026-12-01T09:00:00.000Z"),
              endTimeUnixNano: ns("2026-12-01T09:00:05.000Z"),
              attributes: [{ key: "langfuse.observation.type", value: { stringValue: "agent" } }, { key: "session.id", value: { stringValue: "sess-1" } }]
            },
            {
              traceId: "0af7651916cd43dd8448eb211c80319c",
              spanId: "00f067aa0ba902b7",
              parentSpanId: "b7ad6b7169203331",
              name: "draft reply",
              startTimeUnixNano: ns("2026-12-01T09:00:01.000Z"),
              endTimeUnixNano: ns("2026-12-01T09:00:03.250Z"),
              attributes: [
                { key: "langfuse.observation.type", value: { stringValue: "generation" } },
                { key: "gen_ai.prompt", value: { stringValue: PLANTED_PROMPT } },
                { key: "gen_ai.completion", value: { stringValue: PLANTED_OUTPUT } },
                { key: "gen_ai.usage.input_tokens", value: { intValue: "812" } },
                { key: "gen_ai.usage.output_tokens", value: { intValue: 96 } },
                { key: "pipes.cost.micro_usd", value: { intValue: "1530" } },
                { key: "pipes.node.id", value: { stringValue: "NODE_DRAFT" } }
              ]
            },
            {
              traceId: "0af7651916cd43dd8448eb211c80319c",
              spanId: "5fb397be34d26b51",
              parentSpanId: "b7ad6b7169203331",
              name: "lookup",
              startTimeUnixNano: ns("2026-12-01T09:00:03.500Z"),
              endTimeUnixNano: ns("2026-12-01T09:00:04.000Z"),
              status: { code: 2, message: "upstream refused" },
              attributes: [{ key: "pipes.observation.type", value: { stringValue: "tool" } }, { key: "tool.arguments", value: { stringValue: PLANTED_PROMPT } }]
            }
          ]
        }
      ]
    }
  ]
};

/** A Langfuse observation export (core, basic and usage groups), with its input and output fields present. */
export const LANGFUSE_ROWS = [
  {
    id: "obs-root-1",
    trace_id: "trace-1",
    parent_observation_id: null,
    type: "AGENT",
    name: "planner",
    start_time: "2026-12-01T10:00:00.000Z",
    end_time: "2026-12-01T10:00:09.000Z",
    level: "DEFAULT",
    session_id: "sess-2",
    input: { messages: [PLANTED_PROMPT] },
    output: PLANTED_OUTPUT,
    metadata: {}
  },
  {
    id: "obs-gen-1",
    trace_id: "trace-1",
    parent_observation_id: "obs-root-1",
    type: "GENERATION",
    name: "plan",
    start_time: "2026-12-01T10:00:01.000Z",
    end_time: "2026-12-01T10:00:04.000Z",
    level: "WARNING",
    status_message: "retried once",
    usage_details: { input: 1200, output: 300, total: 1500 },
    cost_details: { input: 0.0012, output: 0.0009, total: 0.0021 },
    input: PLANTED_PROMPT,
    output: PLANTED_OUTPUT,
    metadata: { "pipes.node.id": "NODE_PLAN", "pipes.iteration": 2, note: PLANTED_PROMPT }
  },
  {
    id: "obs-tool-1",
    trace_id: "trace-1",
    parent_observation_id: "obs-root-1",
    type: "TOOL",
    name: "fetch",
    start_time: "2026-12-01T10:00:05.000Z",
    end_time: "2026-12-01T10:00:06.000Z",
    level: "ERROR",
    cost_details: { input: "0.0000004", output: "0.0000002" },
    input: PLANTED_PROMPT,
    output: PLANTED_OUTPUT
  }
];
