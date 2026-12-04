/** Shared salary formatting for adapters that expose structured pay fields. */

const PERIODS: Record<string, string> = {
  year: 'Yearly',
  yearly: 'Yearly',
  annual: 'Yearly',
  month: 'Monthly',
  monthly: 'Monthly',
  week: 'Weekly',
  weekly: 'Weekly',
  day: 'Daily',
  daily: 'Daily',
  hour: 'Hourly',
  hourly: 'Hourly',
};

/** Render a structured salary; null when both bounds are absent. */
export function formatMoney(
  min: number | null | undefined,
  max: number | null | undefined,
  currency: string | null | undefined,
  period: string | null | undefined,
): string | null {
  if (min == null && max == null) return null;
  const fmt = (n: number) => new Intl.NumberFormat('en-US').format(n);
  let amount: string;
  if (min != null && max != null) amount = `${fmt(min)}-${fmt(max)}`;
  else if (min != null) amount = `${fmt(min)}+`;
  else amount = `up to ${fmt(max as number)}`;
  const frequency = period ? PERIODS[period.toLowerCase()] ?? period : null;
  return [currency?.trim(), amount, frequency].filter(Boolean).join(' ');
}

/** Prefix a description with a salary line so the extractor/judge can see it. */
export function withSalaryLine(description: string, salary: string | null | undefined): string {
  const line = (salary ?? '').trim();
  return line ? `Salary: ${line}\n\n${description}`.trim() : description;
}
