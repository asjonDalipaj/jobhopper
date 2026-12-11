/** Judged before scores existed: rank by the middle of the verdict's band, so a legacy "strong" still sorts above a "weak". */
const BAND_MIDDLE = { strong: 88, fair: 62, weak: 37, no: 12 } as const;

export interface Rankable {
  score?: number | null;
  verdict?: keyof typeof BAND_MIDDLE | null;
}

export const fitOf = (job: Rankable): number => {
  const fit = job.score ?? (job.verdict ? BAND_MIDDLE[job.verdict] : undefined);
  return typeof fit === 'number' && Number.isFinite(fit) ? fit : -1;
};

/** Best fit first. Array.sort is stable, so equal fits keep their incoming (newest-first) order. */
export const rankByFit = <T extends Rankable>(jobs: readonly T[]): T[] => [...jobs].sort((a, b) => fitOf(b) - fitOf(a));
