/**
 * Poggle's verification gate (`POST /api/v1/verify`, markdown `docs/evals_and_verification_v1.md`)
 * as the replay grader. Configured by three settings, all on the Next.js server:
 *
 * - `POGGLE_URL`: Poggle's origin, https (or http on this machine).
 * - `POGGLE_API_TOKEN`: an OAuth access token Poggle issued with `evals:write`.
 * - `POGGLE_REPLAY_SUITE`: the slug of the eval suite that grades replays.
 *
 * Any of them missing and there is no grader: replays are recorded as ungraded. A call that fails
 * (no answer, a refusal) is recorded as ungraded with the reason, never as a pass.
 */
import type { ReplayGrade, ReplayGrader } from "@/domain/observed/grade";
import { acceptableUrl } from "@/lib/admetos/bus";

type EnvSource = Record<string, string | undefined>;

const TIMEOUT_MS = 10_000;

export type PoggleConfig = { url: string; token: string; suite: string };

export function poggleConfig(source: EnvSource = process.env): PoggleConfig | null {
  const url = source.POGGLE_URL?.trim().replace(/\/+$/, "");
  const token = source.POGGLE_API_TOKEN?.trim();
  const suite = source.POGGLE_REPLAY_SUITE?.trim();
  if (!url || !token || !suite || !acceptableUrl(url)) return null;
  return { url, token, suite };
}

const VERDICTS = new Set(["pass", "hold", "fail"]);
const GATES = new Set(["go", "hold", "stop"]);

export function poggleGrader(cfg: PoggleConfig, doFetch: typeof fetch = fetch): ReplayGrader {
  return {
    async grade({ subject, outputs }): Promise<ReplayGrade> {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
      let res: Response;
      try {
        res = await doFetch(`${cfg.url}/api/v1/verify`, {
          method: "POST",
          headers: { authorization: `Bearer ${cfg.token}`, "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ urn: subject, suite: cfg.suite, outputs }),
          redirect: "manual",
          signal: controller.signal
        });
      } catch {
        return { state: "ungraded", reason: "Poggle did not answer." };
      } finally {
        clearTimeout(timer);
      }
      if (!res.ok) return { state: "ungraded", reason: `Poggle refused the grade (HTTP ${res.status}).` };
      const body = (await res.json().catch(() => null)) as { data?: Record<string, unknown> } | null;
      const d = body?.data;
      if (!d || !VERDICTS.has(String(d.verdict)) || !GATES.has(String(d.gate_verdict)) || typeof d.run_id !== "string") {
        return { state: "ungraded", reason: "Poggle answered in a shape Pipes could not read." };
      }
      return {
        state: "graded",
        by: "poggle",
        verdict: d.verdict as "pass" | "hold" | "fail",
        gate: d.gate_verdict as "go" | "hold" | "stop",
        verificationId: d.run_id,
        passRate: typeof d.pass_rate === "number" ? d.pass_rate : null,
        reasons: Array.isArray(d.reasons) ? d.reasons.filter((r): r is string => typeof r === "string").slice(0, 10) : []
      };
    }
  };
}

export function replayGraderFromEnv(source: EnvSource = process.env): ReplayGrader | null {
  const cfg = poggleConfig(source);
  return cfg ? poggleGrader(cfg) : null;
}
