import { z } from "zod";
import { isAdmetosEnabled } from "@/lib/admetos/config";

const emptyToUndefined = (value: unknown) => {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
};

const optionalString = z.preprocess(emptyToUndefined, z.string().optional());
const optionalUrl = z.preprocess(emptyToUndefined, z.string().url().optional());

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PIPES_USE_MOCKS: z.string().default("true").transform((value) => value === "true"),
  NEXT_PUBLIC_APP_URL: z.preprocess(emptyToUndefined, z.string().url().default("http://localhost:3000")),
  AUTH0_DOMAIN: optionalString,
  AUTH0_CLIENT_ID: optionalString,
  AUTH0_CLIENT_SECRET: optionalString,
  AUTH0_AUDIENCE: optionalString,
  CONVEX_DEPLOYMENT: optionalString,
  CONVEX_URL: optionalUrl,
  CREEM_API_KEY: optionalString,
  CREEM_WEBHOOK_SECRET: optionalString,
  CREEM_PRODUCT_PRO: optionalString,
  CREEM_PRODUCT_BUILDER: optionalString,
  // "1" sends Creem calls to Creem's test API, the way the official SDK's testMode / serverIdx
  // does; unset or "0" sends them to the live API. The key's prefix is not consulted.
  CREEM_TEST_MODE: z.preprocess(emptyToUndefined, z.enum(["0", "1"]).optional()).transform((value) => value === "1"),
  RESEND_API_KEY: optionalString,
  OPENAI_API_KEY: optionalString,
  OPENAI_MODEL: optionalString,
  MODAL_EXECUTOR_URL: optionalUrl,
  MODAL_EXECUTOR_TOKEN: optionalString,
  PIPES_ADMIN_ALLOWLIST: optionalString,
  // Set by Vercel. Previews build with NODE_ENV=production too, and they are exactly where test
  // payments belong, so a preview may use the test API; the production deployment may not.
  VERCEL_ENV: optionalString
}).superRefine((value, ctx) => {
  // There is no production override: a production deployment that would bill through Creem's
  // test API refuses to start instead of handing out plans for test payments. Off Vercel, a
  // production build counts as production.
  const isProductionDeployment = value.VERCEL_ENV ? value.VERCEL_ENV === "production" : value.NODE_ENV === "production";
  if (isProductionDeployment && value.CREEM_TEST_MODE) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["CREEM_TEST_MODE"], message: "CREEM_TEST_MODE must be unset in production." });
  }
});

export function buildEnv(source: NodeJS.ProcessEnv) {
  return envSchema.parse(source);
}

export const env = buildEnv(process.env);

export const runtimeFlags = {
  useMocks: env.PIPES_USE_MOCKS,
  /** Admetos, when configured, replaces Auth0 entirely. */
  hasAdmetos: isAdmetosEnabled(process.env),
  hasAuth0: !isAdmetosEnabled(process.env) && Boolean(env.AUTH0_DOMAIN && env.AUTH0_CLIENT_ID && env.AUTH0_CLIENT_SECRET),
  hasConvex: Boolean(env.CONVEX_URL),
  hasCreem: Boolean(env.CREEM_API_KEY),
  hasResend: Boolean(env.RESEND_API_KEY),
  hasOpenAI: Boolean(env.OPENAI_API_KEY),
  hasModal: Boolean(env.MODAL_EXECUTOR_URL)
};

export type EffectiveRuntimeMode = "mock" | "provider" | "fallback_mock";

export function resolveRuntimeMode(): { mode: EffectiveRuntimeMode; warning?: string } {
  if (env.PIPES_USE_MOCKS) return { mode: "mock" };
  const missing: string[] = [];
  if (!env.CONVEX_URL) missing.push("CONVEX_URL");
  if (!isAdmetosEnabled(process.env) && !(env.AUTH0_DOMAIN && env.AUTH0_CLIENT_ID && env.AUTH0_CLIENT_SECRET)) missing.push("AUTH0_DOMAIN/AUTH0_CLIENT_ID/AUTH0_CLIENT_SECRET");
  if (missing.length > 0) {
    return { mode: "fallback_mock", warning: `Provider mode requested but incomplete configuration detected: ${missing.join(", ")}. Using mock runtime path.` };
  }
  return { mode: "provider" };
}
