/**
 * Grading a replay. Pipes compares the two versions itself (replay.ts); an independent gate can
 * grade the comparison too. The gate is a port: Poggle's `verify(urn, suite)` in production
 * (src/lib/poggle.ts), a fake in tests, and nothing at all when unconfigured, in which case the
 * replay is recorded as ungraded. A grade never changes the replay's own numbers.
 */

export type ReplayGrade =
  | { state: "ungraded"; reason: string }
  | {
      state: "graded";
      by: "poggle";
      /** Poggle's answer, and the same in Operate's gate vocabulary. */
      verdict: "pass" | "hold" | "fail";
      gate: "go" | "hold" | "stop";
      /** Poggle's verification run, to open the evidence. */
      verificationId: string;
      passRate: number | null;
      reasons: string[];
    };

export interface ReplayGrader {
  /** Non-secret verifier identity. Stored as a digest only. */
  policy?: string;
  /** `subject` is the replay's URN; `outputs` the numbers a suite grades, by name. */
  grade(input: { subject: string; outputs: Record<string, number | string | boolean> }): Promise<ReplayGrade>;
}

export const UNGRADED_OFF: ReplayGrade = { state: "ungraded", reason: "No verification gate is configured." };
