/** 👍/👎 per job, kept on this device (localStorage) and downloadable; keys are `source:external_id`. */
export type Thumb = 'up' | 'down';
export type FeedbackMap = Record<string, Thumb>;

const STORAGE_KEY = 'jobhopper.feedback';

export const feedbackKey = (job: { source: string; external_id: string }): string => `${job.source}:${job.external_id}`;

export function loadFeedback(): FeedbackMap {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => v === 'up' || v === 'down')) as FeedbackMap;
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
  const { [key]: current, ...rest } = feedback;
  return current === thumb ? rest : { ...rest, [key]: thumb };
}
