// Types for index.js, the vendored Admetos conformance kit (see the header of
// index.js for its source and commit), for the part of it Pipes runs:
// the manifest, policy, object event and claim event rules
// (tests/unit/admetos-conformance.test.ts), and the delivery rules
// (tests/unit/admetos-delivery.test.ts). Written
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

/** A fake Admetos platform's outbound side, as the delivery rules hand it to the publisher. */
export interface FakePlatform {
  fetch: typeof fetch;
  eventsUrl: string;
  issuer: string;
}

/** The product's publisher on empty storage (ADR 0060). */
export interface PublisherUnderTest {
  change(platform: FakePlatform): Promise<void>;
  recover(platform: FakePlatform, now: number): Promise<void>;
  deadLetters(): Promise<unknown[]>;
  redrive(eventId: string, now: number): Promise<void>;
}

export interface DeliveryUnderTest {
  app: string;
  issuer?: string;
  eventsUrl?: string;
  fresh(): PublisherUnderTest | Promise<PublisherUnderTest>;
  now?: number;
  notApplicable?: Record<string, string>;
}

export declare const DELIVERY_RULES: readonly string[];
export declare function checkDelivery(t: DeliveryUnderTest): Promise<CheckResult[]>;

export type PublishVerdict = "published" | "retry" | "dead";
export interface DeliveryPolicy {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  leaseMs: number;
  callTimeoutMs: number;
}
export interface DeliveryState {
  status: "pending" | "sent" | "dead";
  attempts: number;
  nextAttemptAt: number;
  claimId?: string;
  lastError?: string;
  sentAt?: number;
  deadAt?: number;
  redrivenAt?: number;
}
export declare const DEFAULT_DELIVERY_POLICY: Readonly<DeliveryPolicy>;
export declare function publishVerdict(status: number | null, body?: unknown): PublishVerdict;
export declare function retryDelayMs(attempts: number, policy?: DeliveryPolicy): number;
export declare function newDelivery(now: number): DeliveryState;
export declare function claimDelivery(row: DeliveryState, now: number, claimId: string, policy?: DeliveryPolicy): DeliveryState | null;
export declare function settleDelivery(
  row: DeliveryState,
  claimId: string | undefined,
  verdict: PublishVerdict,
  now: number,
  error?: string,
  policy?: DeliveryPolicy,
): DeliveryState | null;
export declare function redriveDelivery(row: DeliveryState, now: number): DeliveryState | null;
