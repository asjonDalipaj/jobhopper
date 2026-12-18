/** Least time between two board starts of an ATS kind that answers a burst with 429 (Workday, Workable, Teamtailor, Factorial); other kinds are not paced. */
export const PACED_GAP_MS: Record<string, number> = { workday: 400, workable: 1000, teamtailor: 300, factorial: 400 };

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
