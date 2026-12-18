/**
 * ATS kinds that answer a burst with HTTP 429 (measured: 52 of 63 Workday boards in a scheduled scan from a
 * shared runner address; Workable and Teamtailor were already known to throttle). The value is the least time
 * between two board starts of that kind; every other kind is not paced.
 */
export const PACED_GAP_MS: Record<string, number> = { workday: 400, workable: 400, teamtailor: 300 };

/** Resolves when `key` may start another request: starts of one key are at least its gap apart, other keys are free. */
export function makePacer(gaps: Record<string, number> = PACED_GAP_MS): (key: string) => Promise<void> {
  const next = new Map<string, number>();
  return async (key) => {
    const gap = gaps[key];
    if (!gap) return;
    const now = Date.now();
    const at = Math.max(now, next.get(key) ?? 0);
    next.set(key, at + gap);
    if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now));
  };
}
