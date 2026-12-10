import type { Job } from '../types';
import { formatSalary } from '../utils';
import { yearsLabel } from './cardFacts';

export type ChipTone = 'good' | 'warn' | 'neutral';
export interface FitChip {
  /** Which of the four questions it answers (Effort is a fifth, about the cost of applying). */
  facet: 'Real' | 'Reachable' | 'Right' | 'Rewarding' | 'Effort';
  label: string;
  tone: ChipTone;
  title: string;
}

/** A posting this old and still listed is a weak sign of a ghost job; younger ones are normal hiring time. */
export const LONG_OPEN_DAYS = 45;

/** Whole days since the posting first appeared (the earliest copy of a group), or null without a usable date. */
export function openDays(job: Pick<Job, 'posted_at' | 'group_first_posted'>, now = Date.now()): number | null {
  const at = Date.parse(job.group_first_posted || job.posted_at || '');
  return Number.isNaN(at) ? null : Math.max(0, Math.floor((now - at) / 86_400_000));
}

const SCOPE: Record<string, string> = { worldwide: 'Remote, worldwide', eu: 'Remote, EU only', listed_countries: 'Remote, some countries', one_country: 'Remote, one country' };

/**
 * Four quick answers per card, all read from fields the snapshot already carries (no extra model call):
 * Real (who the employer is), Reachable (can the candidate take it), Right (level), Rewarding (stated pay).
 * A facet with nothing known is left out rather than shown as a guess, except pay: "not stated" is itself useful.
 */
export function fitChips(job: Job): FitChip[] {
  const chips: FitChip[] = [];
  const cls = job.employer_class;
  if (cls === 'product') chips.push({ facet: 'Real', label: 'Product company', tone: 'good', title: 'The employer builds its own product' });
  else if (cls === 'consultancy' || cls === 'recruiter' || cls === 'public') chips.push({ facet: 'Real', label: cls === 'public' ? 'Public sector' : cls === 'recruiter' ? 'Recruiter' : 'Consultancy', tone: 'warn', title: 'Not a product company: the work is for a client or an agency' });
  else if (job.employer_type === 'External') chips.push({ facet: 'Real', label: 'Recruiter', tone: 'warn', title: 'Posted by a recruiter or staffing agency' });

  if (job.repost_count) {
    const since = job.group_first_posted ? new Date(job.group_first_posted).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null;
    chips.push({ facet: 'Real', label: `Reposted ×${job.repost_count + 1}`, tone: 'warn', title: `The same posting was listed ${job.repost_count + 1} times here${since ? `, first on ${since}` : ''}: a role that keeps coming back may not be urgent` });
  }

  if (job.reappeared) {
    chips.push({ facet: 'Real', label: `Vanished and came back${job.reappeared > 1 ? ` ×${job.reappeared}` : ''}`, tone: 'warn', title: 'This posting dropped off the board for days and then returned: a sign it is kept up as a pipeline rather than filled' });
  }

  const open = openDays(job);
  if (open !== null && open >= LONG_OPEN_DAYS && !job.repost_count) {
    chips.push({ facet: 'Real', label: `Open ${open} days`, tone: 'warn', title: `Dated ${open} days ago and still listed (some boards date a posting by its last update): roles open this long are often slow, filled quietly or kept up as a pipeline` });
  }

  if ((job.source === 'workday' || job.source === 'successfactors') && (job.group_members?.length ?? 1) <= 1) {
    chips.push({ facet: 'Effort', label: 'Usually needs an account', tone: 'neutral', title: `Applying goes through the employer's own ${job.source === 'workday' ? 'Workday' : 'SuccessFactors'} portal, which in most tenants means creating an account and re-entering your CV` });
  }

  const e = job.eligibility;
  const remote = job.workplace_type === 'Remote';
  const reach = remote ? (e?.remote_scope ? (SCOPE[e.remote_scope] ?? 'Remote') : 'Remote') : job.workplace_type;
  if (reach) {
    const narrow = e?.remote_scope === 'one_country' || e?.remote_scope === 'listed_countries';
    chips.push({ facet: 'Reachable', label: reach, tone: remote && !narrow ? 'good' : remote ? 'neutral' : 'warn', title: 'Where the work happens and who may take it' });
  }
  if (e?.requires_work_authorization && e.visa_sponsorship !== true) chips.push({ facet: 'Reachable', label: 'Work permit needed', tone: 'warn', title: 'The posting requires existing work authorisation' });
  if (e?.required_languages?.length) chips.push({ facet: 'Reachable', label: `Needs ${e.required_languages.map((l) => l.toUpperCase()).join('/')}`, tone: 'warn', title: 'A non-English language is required' });

  const years = yearsLabel(job.experience_min_years);
  if (years) chips.push({ facet: 'Right', label: years, tone: 'neutral', title: 'Years of experience, read from the posting text: may be inexact' });
  if (e?.seniority) chips.push({ facet: 'Right', label: String(e.seniority).replace(/^./, (c) => c.toUpperCase()), tone: 'neutral', title: 'Level the posting asks for' });

  const pay = formatSalary(job);
  chips.push(pay ? { facet: 'Rewarding', label: pay, tone: 'good', title: 'As stated in the posting' } : { facet: 'Rewarding', label: 'Pay not stated', tone: 'neutral', title: 'The posting does not state pay' });
  return chips;
}

/** True when the posting states pay. */
export const hasPay = (job: Job): boolean => Boolean(formatSalary(job));
