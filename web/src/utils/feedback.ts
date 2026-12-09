/**
 * 👍/👎 on a job, kept on this device (localStorage, like applied jobs) and downloadable as the
 * same `{ job, rating }` shape the calibration eval reads, so real use feeds the judge's tests.
 * Keyed by `source:external_id`, the identity the snapshot and ratings files use.
 */
export type Thumb = 'up' | 'down';
export type FeedbackMap = Record<string, Thumb>;

const STORAGE_KEY = 'jobhopper.feedback';

export const feedbackKey = (job: { source: string; external_id: string }): string => `${job.source}:${job.external_id}`;

export function loadFeedback(): FeedbackMap {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(parsed ?? {}).filter(([, v]) => v === 'up' || v === 'down')) as FeedbackMap;
  } catch {
    return {};
  }
}

export function saveFeedback(feedback: FeedbackMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(feedback));
  } catch {
    // Storage full or unavailable: the vote just will not persist.
  }
}

/** A thumb already given is cleared by giving it again. */
export function toggleThumb(feedback: FeedbackMap, key: string, thumb: Thumb): FeedbackMap {
  const next = { ...feedback };
  if (next[key] === thumb) delete next[key];
  else next[key] = thumb;
  return next;
}

/** The download: one entry per voted job, with the note-free shape the eval already reads. */
export function feedbackExport(feedback: FeedbackMap): Array<{ job: string; thumb: Thumb }> {
  return Object.entries(feedback).map(([job, thumb]) => ({ job, thumb }));
}
