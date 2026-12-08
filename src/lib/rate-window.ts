/** Seconds until the fixed window that holds `now` ends, at least 1. */
export function secondsToWindowEnd(now: string, windowSeconds: number): number {
  const ms = new Date(now).getTime();
  const end = (Math.floor(ms / (windowSeconds * 1000)) + 1) * windowSeconds * 1000;
  return Math.max(1, Math.ceil((end - ms) / 1000));
}
