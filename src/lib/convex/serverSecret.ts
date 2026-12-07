/**
 * The one secret that makes Convex reachable only from the Next.js server.
 * Every public function in `convex/` requires it, because none of them takes a
 * caller identity: the Next.js server authenticates the person, then calls
 * Convex. Pure (no Node APIs) so the Convex runtime can import it.
 *
 * `PIPES_CONVEX_SECRET` is the name; `ADMETOS_CONVEX_SECRET` is still read as
 * an alias so deployments set up for Sign in with Admetos keep working.
 */

export const MIN_SERVER_SECRET_LENGTH = 32;

type EnvSource = Record<string, string | undefined>;

/** The configured secret, or null when it is unset or too short to trust. */
export function serverSecretFrom(source: EnvSource): string | null {
  const value = (source.PIPES_CONVEX_SECRET?.trim() || source.ADMETOS_CONVEX_SECRET?.trim()) ?? "";
  return value.length >= MIN_SERVER_SECRET_LENGTH ? value : null;
}

/** Constant time in the inputs' contents: every character is compared. */
export function secretsMatch(given: string, expected: string): boolean {
  let diff = given.length ^ expected.length;
  const length = Math.max(given.length, expected.length);
  for (let i = 0; i < length; i += 1) diff |= (given.charCodeAt(i) || 0) ^ (expected.charCodeAt(i) || 0);
  return diff === 0;
}

/** Fails closed: no configured secret refuses every call. Never echoes either value. */
export function isServerCall(given: unknown, source: EnvSource): boolean {
  const expected = serverSecretFrom(source);
  return expected !== null && typeof given === "string" && secretsMatch(given, expected);
}
