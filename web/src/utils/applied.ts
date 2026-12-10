/**
 * Applied-job tracking, persisted to localStorage so it works on the static
 * hosted site (phone included). Keyed by `${source}-${external_id}`, which is
 * unique across the snapshot (see web/src/App.tsx job keys).
 */

const STORAGE_KEY = 'jobhopper.applied';

export function appliedKey(job: { source: string; external_id: string }): string {
  return `${job.source}-${job.external_id}`;
}

/**
 * When the user applied to a job, looking at every copy of its group: the card shows
 * the group's lead, which can change between snapshots, but the copy applied to
 * (localStorage) may be a different one. localStorage wins over the snapshot value.
 */
export function appliedAtFor(
  job: { source: string; external_id: string; applied_at?: string | null; group_members?: string[] },
  applied: Record<string, string>,
): string | null {
  const keys = [appliedKey(job), ...(job.group_members ?? [])];
  // '' is a tombstone left by Undo: it outranks a snapshot that still carries the old flag.
  // A real date on any group key wins (a lead that changed may hold only a tombstone).
  const stored = keys.map((key) => applied[key]).filter((value) => value !== undefined);
  return stored.find(Boolean) ?? (stored.length ? null : (job.applied_at ?? null));
}

export function loadApplied(): Record<string, string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveApplied(applied: Record<string, string>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(applied));
  } catch {
    // Storage full or unavailable (private mode) — tracking just won't persist.
  }
}
