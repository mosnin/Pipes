// Types for index.js, the vendored Admetos conformance kit (see the header of
// index.js for its source and commit), for the part of it Pipes runs:
// the manifest, policy, object event and claim event rules
// (tests/unit/admetos-conformance.test.ts). Written
// by hand from the kit's src/index.ts; manifests are `unknown` here because
// the kit's zod contracts are bundled into index.js rather than exported.

export interface AppUnderTest {
  manifest: unknown;
  /** The app's MCP `tools/list` result (or its `tools` array), as its endpoint answers it. */
  mcpTools?: () => Promise<unknown>;
  /** Names of tools that spend money. Each must be declared external, with the billing area. */
  spendingTools?: string[];
  /** Envelopes the app publishes about its records, as it really builds them. */
  objectEvents?: () => Promise<unknown[]>;
  /** Envelopes of every claim type the manifest publishes, as the app really builds them. */
  claimEvents?: () => Promise<unknown[]>;
  linkedPersonClaimEvents?: (subject: string) => Promise<unknown[]>;
  notApplicable?: Record<string, string>;
}

export interface CheckResult {
  id: string;
  ok: boolean;
  detail?: string;
  notApplicable?: string;
}

export declare const RULE_IDS: readonly string[];
export declare const LINKED_SUBJECT: string;

export declare function runConformance(
  app: AppUnderTest,
  opts?: { issuer?: unknown },
): Promise<{ ok: boolean; results: CheckResult[] }>;

export declare function formatResults(results: readonly CheckResult[]): string;
