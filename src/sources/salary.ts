/** Shared salary formatting for adapters that expose structured pay fields. */

const PERIODS: Record<string, string> = {
  year: 'Yearly',
  yearly: 'Yearly',
  annual: 'Yearly',
  annum: 'Yearly',
  annually: 'Yearly',
  month: 'Monthly',
  monthly: 'Monthly',
  week: 'Weekly',
  weekly: 'Weekly',
  day: 'Daily',
  daily: 'Daily',
  hour: 'Hourly',
  hourly: 'Hourly',
  biweekly: 'Bi-Weekly',
  'bi-weekly': 'Bi-Weekly',
  fortnightly: 'Bi-Weekly',
  y: 'Yearly',
  m: 'Monthly',
  w: 'Weekly',
  d: 'Daily',
  h: 'Hourly',
};

type Amount = number | string | null | undefined;

/** Zero and empty strings are "not stated" in these APIs; never format them. */
function amount(value: Amount): number | null {
  if (value == null) return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Render a structured salary; null when both bounds are absent. */
export function formatMoney(
  min: Amount,
  max: Amount,
  currency: string | null | undefined,
  period: string | null | undefined,
): string | null {
  const low = amount(min);
  const high = amount(max);
  if (low == null && high == null) return null;
  const fmt = (n: number) => new Intl.NumberFormat('en-US').format(n);
  let bounds: string;
  if (low != null && high != null) bounds = `${fmt(low)}-${fmt(high)}`;
  else if (low != null) bounds = `${fmt(low)}+`;
  else bounds = `up to ${fmt(high as number)}`;
  const frequency = period ? PERIODS[period.toLowerCase()] ?? null : null;
  return [currency?.trim(), bounds, frequency].filter(Boolean).join(' ');
}

/** Prefix a description with a salary line so the extractor/judge can see it. */
export function withSalaryLine(description: string, salary: string | null | undefined): string {
  const line = (salary ?? '').trim();
  return line ? `Salary: ${line}\n\n${description}`.trim() : description;
}
