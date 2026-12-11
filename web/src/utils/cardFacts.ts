/**
 * How long ago a posting appeared, rolling: "<1h ago", "2h ago", "Yesterday", "3 days ago", "2 weeks ago", then the
 * date. A date with no time ("2026-12-10") is counted in calendar days. Minutes are not shown: a tab left open would
 * keep saying "5m ago". Empty for a missing or unreadable date.
 */
export function relativeAge(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '';
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const at = dateOnly ? new Date(+dateOnly[1], +dateOnly[2] - 1, +dateOnly[3]).getTime() : Date.parse(iso);
  if (Number.isNaN(at)) return '';
  const asDate = () => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); // the viewer's own time zone, like the rest of the board
  if (at - now > D_MS) return asDate();
  let days: number;
  if (dateOnly) {
    const today = new Date(now);
    days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - at) / D_MS);
    if (days <= 0) return 'Today';
  } else {
    const hours = Math.floor(Math.max(0, now - at) / 3_600_000);
    if (hours < 1) return '<1h ago';
    if (hours < 24) return `${hours}h ago`;
    days = Math.floor(hours / 24);
  }
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 30) {
    const weeks = Math.floor(days / 7);
    return `${weeks} week${weeks === 1 ? '' : 's'} ago`;
  }
  return asDate();
}

const D_MS = 86_400_000;

/** "5+ yrs" for the experience a posting asks for; null when it asks for none, or the extracted number is not believable. */
export function yearsLabel(minYears: number | null | undefined): string | null {
  if (typeof minYears !== 'number' || !Number.isInteger(minYears) || minYears < 1 || minYears > 20) return null;
  return `${minYears}+ yr${minYears === 1 ? '' : 's'}`;
}

/** One spelling for labels that arrive as "Full Time", "FullTime" or "remote": sentence case. */
export function tidyLabel(label: string): string {
  const words = label.trim().replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The workplace and employment-type pills a card still needs: those a quick-read chip does not already say. */
export function metaPills(job: { workplace_type?: string | null; employment_type?: string | null }, chipLabels: string[]): string[] {
  const said = chipLabels.map((label) => label.toLowerCase());
  const out: string[] = [];
  for (const raw of [job.workplace_type, job.employment_type]) {
    const label = raw ? tidyLabel(raw) : '';
    if (label && !out.includes(label) && !said.some((text) => text.includes(label.toLowerCase()))) out.push(label);
  }
  return out;
}
