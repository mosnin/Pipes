export type VoteLimit = 3 | 5;

/** A vote is a successful route receipt. Stop only when the result is
 * irrevocable or no route can reach an absolute majority with the calls left. */
export function tally(votes: readonly string[], limit: VoteLimit) {
  const counts = new Map<string, number>();
  for (const vote of votes) counts.set(vote, (counts.get(vote) ?? 0) + 1);
  const needed = Math.floor(limit / 2) + 1;
  const left = limit - votes.length;
  for (const [route, n] of counts) if (n >= needed) return { state: "chosen", route, needed } as const;
  const possible = Math.max(0, ...counts.values()) + left >= needed;
  return { state: possible ? "pending" : "split", needed } as const;
}
