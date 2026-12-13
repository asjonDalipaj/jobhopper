import { useState } from 'react';
import { SlidersHorizontal, BarChart3 } from 'lucide-react';
import type { FilterState } from '../types';
import { visibleVerdicts } from '../utils/verdictChips';

type VerdictCounts = Record<FilterState['verdict'], number>;

interface Props {
  filters: FilterState;
  onChange: (filters: FilterState) => void;
  verdictCounts: VerdictCounts;
  rejectedCount: number;
  unenriched: number;
  today: string;
  showActivity: boolean;
  onToggleActivity: () => void;
}

const CHIP = 'inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border-2 px-4 text-sm font-bold transition-colors';
const chip = (on: boolean) => `${CHIP} ${on ? 'border-brand bg-brand text-on-brand' : 'border-line bg-surface-well text-ink hover:border-line-strong'}`;
/** One scrolling row on a phone (padded so the focus ring is not clipped), wrapping from sm up. */
const ROW = 'relative flex gap-2 overflow-x-auto pb-1 pl-1 pr-10 pt-1 [scrollbar-width:none] [mask-image:linear-gradient(to_right,#000_calc(100%-36px),transparent)] sm:flex-wrap sm:overflow-visible sm:pr-1 sm:[mask-image:none]';
const FIELD = 'mt-2 min-h-11 w-full rounded-2xl border-2 border-line bg-surface px-3 text-sm text-ink';

const VERDICTS: [FilterState['verdict'], string][] = [
  ['relevant', 'Relevant'], ['strong', 'Strong'], ['fair', 'Fair'], ['weak', 'Weak'], ['unjudged', 'Not reviewed'], ['no', 'Pass'], ['all', 'Everything'],
];

/** Match, quick toggles and the rest of the filters, as chips: one scrolling row on a phone, wrapping on a desktop. */
export function BoardFilters({ filters, onChange, verdictCounts, rejectedCount, unenriched, today, showActivity, onToggleActivity }: Props) {
  const [more, setMore] = useState(false);
  const set = (patch: Partial<FilterState>) => onChange({ ...filters, ...patch });
  const showingToday = filters.dateFrom === today && filters.dateTo === today;
  const moreActive = [filters.maxYears !== '', filters.applied !== 'all', Boolean(filters.dateFrom || filters.dateTo) && !showingToday].filter(Boolean).length;

  return (
    <div className="space-y-3">
      <div role="group" aria-label="Match" className={ROW}>
        {VERDICTS.filter(([value]) => visibleVerdicts(verdictCounts, filters.verdict).includes(value)).map(([value, label]) => (
          <button key={value} type="button" aria-pressed={filters.verdict === value} onClick={() => set({ verdict: value })} className={chip(filters.verdict === value)}>
            {label} <span className="text-xs font-semibold tabular-nums opacity-70">{verdictCounts[value]}</span>
          </button>
        ))}
      </div>

      <div role="group" aria-label="Quick filters" className={ROW}>
        <button type="button" aria-pressed={filters.remoteOnly} onClick={() => set({ remoteOnly: !filters.remoteOnly })} className={chip(filters.remoteOnly)}>Remote</button>
        <button type="button" aria-pressed={filters.newOnly} onClick={() => set({ newOnly: !filters.newOnly })} title="Posted in the last 3 days (undated roles: first seen)" aria-describedby="hint-new" className={chip(filters.newOnly)}>New<span id="hint-new" className="sr-only">Posted in the last 3 days, or first seen then when undated</span></button>
        <button type="button" aria-pressed={showingToday} onClick={() => set({ dateFrom: showingToday ? '' : today, dateTo: showingToday ? '' : today })} className={chip(showingToday)}>Posted today</button>
        <button type="button" aria-pressed={filters.directOnly} onClick={() => set({ directOnly: !filters.directOnly })} title="Skips consultancies, recruiters and the public sector" aria-describedby="hint-product" className={chip(filters.directOnly)}>Product companies<span id="hint-product" className="sr-only">Skips consultancies, recruiters and the public sector</span></button>
        <button type="button" aria-pressed={filters.payOnly} onClick={() => set({ payOnly: !filters.payOnly })} title="Skips postings with no stated salary" aria-describedby="hint-pay" className={chip(filters.payOnly)}>Pay stated<span id="hint-pay" className="sr-only">Skips postings with no stated salary</span></button>
        <button type="button" aria-expanded={more} aria-controls="more-filters" onClick={() => setMore(!more)} className={chip(more || moreActive > 0)}>
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" /> More filters{moreActive > 0 ? ` (${moreActive})` : ''}
        </button>
        <button type="button" aria-pressed={showActivity} onClick={onToggleActivity} className={chip(showActivity)}>
          <BarChart3 className="h-4 w-4" aria-hidden="true" /> Activity
        </button>
      </div>

      {more && (
        <div id="more-filters" className="grid gap-4 rounded-[22px] border-2 border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="text-sm font-bold" htmlFor="years-filter">Max years required</label>
            <select id="years-filter" value={filters.maxYears} onChange={(event) => set({ maxYears: event.target.value })} className={FIELD}>
              <option value="">Any</option>
              <option value="2">2 or fewer</option>
              <option value="3">3 or fewer</option>
              <option value="5">5 or fewer</option>
              <option value="8">8 or fewer</option>
            </select>
            {unenriched > 0 && <p className="mt-2 text-xs text-ink-soft">{unenriched} role{unenriched === 1 ? '' : 's'} not analysed yet: unknown values stay visible.</p>}
          </div>
          <div>
            <label className="text-sm font-bold" htmlFor="applied-filter">Applications</label>
            <select id="applied-filter" value={filters.applied} onChange={(event) => set({ applied: event.target.value as FilterState['applied'] })} className={FIELD}>
              <option value="all">All roles</option>
              <option value="applied">Applied only</option>
              <option value="not">Not applied yet</option>
            </select>
          </div>
          <div>
            <label className="text-sm font-bold" htmlFor="date-from">Posted from</label>
            <input id="date-from" type="date" value={filters.dateFrom} onChange={(event) => set({ dateFrom: event.target.value })} className={FIELD} />
          </div>
          <div>
            <label className="text-sm font-bold" htmlFor="date-to">Posted to</label>
            <input id="date-to" type="date" value={filters.dateTo} onChange={(event) => set({ dateTo: event.target.value })} className={FIELD} />
          </div>
        </div>
      )}

      {rejectedCount > 0 && filters.verdict === 'relevant' && <p className="text-xs text-ink-soft">{rejectedCount} more roles the judge rejected are never listed here.</p>}
    </div>
  );
}
