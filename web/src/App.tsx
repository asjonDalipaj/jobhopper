import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { AnimatePresence } from 'motion/react';
import { Header } from './components/Header';
import { FilterBar } from './components/FilterBar';
import { JobCard } from './components/JobCard';
import { SAMPLE_JOBS } from './data/mockJobs';
import { matchesLocation, getLocationFilterOptions } from './data/locations';
import type { Job, FilterState } from './types';
import { toLocalDay, isNewJob, sortJobs, leadJobs } from './utils';
import { hasPay } from './utils/fitChips';
import { askReason, loadRatings, ratingKey, ratingsExport, saveRatings, MAX_ASKS_PER_VISIT, type AskReason, type Rating, type RatingMap } from './utils/calibrationPrompt';
import { appliedKey, appliedAtFor, loadApplied, saveApplied } from './utils/applied';
import { companyKey, isHidden, loadHidden, saveHidden, toggleHidden, type HiddenMap } from './utils/hiddenCompanies';
import { feedbackKey, loadFeedback, saveFeedback, toggleThumb, type Thumb, type FeedbackMap } from './utils/feedback';
import { loadFilters, saveFilters } from './utils/filterUrl';
import { ApplyToast } from './components/ApplyToast';
import { PrepDialog } from './components/PrepDialog';
import { latestPreps, localBase, prepKey, type PrepRun } from './lib/prep';
import { ActivityPanel } from './components/ActivityPanel';
import { LoadingBoard } from './components/LoadingBoard';
import { CountUp } from './components/CountUp';
import { useFlipList } from './utils/useFlipList';
import { Inbox, SlidersHorizontal } from 'lucide-react';

/** Judged before scores existed: rank by the middle of the verdict's band, so a legacy "strong" still sorts above a "weak". */
const BAND_MIDDLE = { strong: 88, fair: 62, weak: 37, no: 12 } as const;
const fitOf = (job: Job): number => job.score ?? (job.verdict ? BAND_MIDDLE[job.verdict] : -1);

const initialFilters: FilterState = {
  search: '',
  verdict: 'relevant',
  country: '',
  dateFrom: '',
  dateTo: '',
  remoteOnly: false,
  newOnly: false,
  applied: 'all',
  directOnly: false,
  payOnly: false,
  maxYears: '',
  sort: 'newest',
};

export function App() {
  const [jobs, setJobs] = useState<Job[]>([]);
  /** Jobs the judge rejected: the hosted snapshot does not list them, only counts them. */
  const [rejectedCount, setRejectedCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState<FilterState>(() => loadFilters(initialFilters));
  const [applied, setApplied] = useState<Record<string, string>>(() => loadApplied());
  const [feedback, setFeedback] = useState<FeedbackMap>(() => loadFeedback());
  const [hidden, setHidden] = useState<HiddenMap>(() => loadHidden());
  const [showHidden, setShowHidden] = useState(false);
  const [justHid, setJustHid] = useState<string | null>(null);
  const toggleCompany = (company: string) => {
    setHidden((prev) => toggleHidden(prev, company, toLocalDay(new Date().toISOString())));
    setJustHid(isHidden(hidden, company) ? null : company);
  };
  useEffect(() => saveHidden(hidden), [hidden]);
  useEffect(() => {
    if (!justHid) return;
    const timer = window.setTimeout(() => setJustHid(null), 8000);
    return () => window.clearTimeout(timer);
  }, [justHid]);
  const [ratings, setRatings] = useState<RatingMap>(() => loadRatings());
  /** Cards that asked "was the verdict right?" on this visit (capped), and why. */
  const [asks, setAsks] = useState<Record<string, AskReason>>({});
  const [toastJob, setToastJob] = useState<Job | null>(null);
  const [showActivity, setShowActivity] = useState(false);
  const [prepBase, setPrepBase] = useState<string | null>(null);
  const [prepProbed, setPrepProbed] = useState(false);
  const [preps, setPreps] = useState<Record<string, PrepRun>>({});
  const [prepJob, setPrepJob] = useState<Job | null>(null);

  // Auto-fill needs the local CLI. Same origin when served by `jobhopper ui`;
  // the hosted build reaches the same server through http://localhost:3333.
  useEffect(() => {
    let alive = true;
    void localBase().then(async (base) => {
      if (!alive) return;
      setPrepBase(base);
      if (base === null) {
        setPrepProbed(true);
        return;
      }
      const runs = await latestPreps(base);
      if (!alive) return;
      setPreps(Object.fromEntries(runs.map((run) => [`${run.source}:${run.externalId}`, run])));
      setPrepProbed(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const lastMarkedAt = useRef(0);
  const markApplied = (job: Job) => {
    const appliedAt = new Date().toISOString();
    lastMarkedAt.current = Date.now();
    setApplied((prev) => {
      const next = { ...prev, [appliedKey(job)]: appliedAt };
      saveApplied(next);
      return next;
    });
    // Sync into the local DB when the local server is running, so scheduled
    // snapshots carry the flag. Static hosted site: fire-and-forget, ignore.
    void fetch('/api/applied', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: job.source, externalId: job.external_id, appliedAt }),
    }).catch(() => undefined);
  };

  const votes = Object.keys(feedback).length;
  const answers = Object.keys(ratings).length;

  /** Opening Details is the moment to ask: pick the card once per visit, up to the cap. */
  const openJob = (job: Job) =>
    setAsks((prev) => {
      const key = ratingKey(job);
      const reason = askReason(job, ratings);
      return prev[key] || !reason || Object.keys(prev).length >= MAX_ASKS_PER_VISIT ? prev : { ...prev, [key]: reason };
    });

  const rateVerdict = (job: Job, rating: Rating, note: string) =>
    setRatings((prev) => {
      const next = { ...prev, [ratingKey(job)]: { rating, note, at: new Date().toISOString(), judged: job.verdict ?? null } };
      saveRatings(next);
      return next;
    });

  const downloadRatings = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(ratingsExport(ratings), null, 2)], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: 'ratings.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const rateJob = (job: Job, thumb: Thumb) =>
    setFeedback((prev) => {
      const next = toggleThumb(prev, feedbackKey(job), thumb);
      saveFeedback(next);
      return next;
    });

  const downloadFeedback = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(Object.entries(feedback).map(([job, thumb]) => ({ job, thumb })), null, 2)], { type: 'application/json' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: 'feedback.json' });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  /** Card button: mark applied, or clear a mark made on this device (the card's whole group, as appliedAtFor reads it). */
  const toggleApplied = (job: Job) => {
    if (!effectiveAppliedAt(job)) return markApplied(job);
    // The same spot flips from Mark to Undo: a double-click must not mark and instantly undo,
    // because the mark has already been sent to the local DB, which undo does not reach.
    if (Date.now() - lastMarkedAt.current < 1500) return;
    const keys = [appliedKey(job), ...(job.group_members ?? [])];
    setApplied((prev) => {
      const next = { ...prev };
      for (const key of keys) next[key] = '';
      saveApplied(next);
      return next;
    });
    // Clear the local DB's flag too (a no-op on the static site). Members are matched against the loaded rows:
    // splitting a `source-external_id` key is unsafe, since sources like "aggregator-jooble" contain dashes.
    const members = new Set(keys);
    for (const member of jobs.filter((j) => members.has(appliedKey(j)))) {
      void fetch('/api/applied', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: member.source, externalId: member.external_id, appliedAt: null }),
      }).catch(() => undefined);
    }
  };

  /** localStorage wins (device-specific), snapshot value as fallback. */
  const effectiveAppliedAt = (job: Job): string | null => appliedAtFor(job, applied);

  const prepStateFor = (job: Job): 'none' | 'ready' | 'running' | 'waiting' | 'submitted' => {
    const run = preps[prepKey(job)];
    // The chip says "submitted" only while the job is still marked applied (undo clears both).
    if (run?.result?.submitted && effectiveAppliedAt(job)) return 'submitted';
    if (run?.awaitingReview) return 'waiting';
    if (run?.stage === 'running') return 'running';
    return run?.result?.artifacts.cv ? 'ready' : 'none';
  };

  // A confirmed submission is an application: record it like the Apply toast
  // does (localStorage for the static site, DB when the local server runs).
  const recordSubmission = useCallback((run: PrepRun) => {
    if (!run.result?.submitted) return;
    const key = `${run.source}-${run.externalId}`;
    const appliedAt = run.finishedAt ?? new Date().toISOString();
    setApplied((prev) => {
      if (prev[key] !== undefined) return prev; // a mark, or an Undo tombstone: a finished run must not re-mark it
      const next = { ...prev, [key]: appliedAt };
      saveApplied(next);
      return next;
    });
    void fetch('/api/applied', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: run.source, externalId: run.externalId, appliedAt }),
    }).catch(() => undefined);
  }, []);

  const prepFinished = useCallback((run: PrepRun) => {
    setPreps((prev) => ({ ...prev, [`${run.source}:${run.externalId}`]: run }));
    recordSubmission(run);
  }, [recordSubmission]);

  // Review runs can sit open for a while, so keep the card chips fresh while
  // anything is in flight (the dialog also polls its own run).
  const anyRunning = Object.values(preps).some((run) => run.stage === 'running');
  useEffect(() => {
    // Same-origin base is '' (truthy check would disable polling here).
    if (prepBase === null || !anyRunning) return;
    const timer = window.setInterval(() => {
      void latestPreps(prepBase).then((runs) => {
        // Merge: latestPreps only returns finished runs, so replacing the map
        // would drop the run that is currently waiting for you.
        setPreps((prev) => {
          const next = { ...prev };
          for (const run of runs) next[`${run.source}:${run.externalId}`] = run;
          return next;
        });
        // The dialog may be closed while the review window is submitted, so the
        // applied flag must not depend on it being open.
        for (const run of runs) recordSubmission(run);
      });
    }, 4000);
    return () => window.clearInterval(timer);
  }, [prepBase, anyRunning, recordSubmission]);

  useEffect(() => {
    async function loadData() {
      try {
        const injected = (window as unknown as { __INITIAL_JOBS__?: Job[] }).__INITIAL_JOBS__;
        if (Array.isArray(injected) && injected.length > 0) {
          setJobs(sortJobs(leadJobs(injected)));
          setLoading(false);
          return;
        }
      } catch {
        // No injected data.
      }

      // Hosted (static) deploy: the build copies the committed snapshot to /jobs.json.
      try {
        const res = await fetch('/jobs.json');
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data) && data.length > 0) {
            setJobs(sortJobs(leadJobs(data)));
            setLoading(false);
            // Fire and forget: the static site may not have the summary.
            fetch('/summary.json').then((r) => (r.ok ? r.json() : null)).then((s) => setRejectedCount(Number(s?.rejected) || 0)).catch(() => undefined);
            return;
          }
        }
      } catch {
        // Snapshot missing; fall through to sample data.
      }

      // No snapshot (a fresh checkout): fall back to the local database through `jobhopper ui`. It has no
      // employer class, eligibility or grouping, so the snapshot is always preferred when it exists.
      try {
        const res = await fetch('/api/jobs');
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data) && data.length > 0) {
            setJobs(sortJobs(leadJobs(data)));
            setLoading(false);
            return;
          }
        }
      } catch {
        // Local server not running.
      }

      setJobs(sortJobs(SAMPLE_JOBS));
      setLoading(false);
    }

    loadData();
  }, []);

  const filteredJobs = useMemo(() => jobs.filter((job) => {
    // A company you hid stays hidden, except postings you already applied to: those are live applications.
    if (isHidden(hidden, job.company) && !appliedAtFor(job, applied)) return false;
    if (filters.verdict === 'relevant') {
      // The default view: rejected roles stay out of the way, unjudged ones stay in.
      if (job.verdict === 'no') return false;
    } else if (filters.verdict !== 'all') {
      if (filters.verdict === 'unjudged') {
        if (job.verdict) return false;
      } else if (job.verdict !== filters.verdict) return false;
    }

    if (filters.remoteOnly) {
      const loc = (job.location || '').toLowerCase();
      const remote = job.workplace_type?.toLowerCase().includes('rem') || loc.includes('remote');
      if (!remote) return false;
    }

    if (filters.newOnly && !isNewJob(job)) return false;
    if (filters.payOnly && !hasPay(job)) return false;

    // Extracted fields: unknown values are kept rather than silently excluded —
    // a row we have not enriched yet is not evidence of a mismatch.
    if (filters.directOnly && (job.employer_class ? ['consultancy', 'recruiter', 'public'].includes(job.employer_class) : job.employer_type === 'External')) return false;
    if (filters.maxYears !== '') {
      const limit = Number(filters.maxYears);
      const required = job.experience_min_years;
      if (typeof required === 'number' && required > limit) return false;
    }

    if (filters.applied !== 'all') {
      const isApplied = Boolean(appliedAtFor(job, applied));
      if (filters.applied === 'applied' ? !isApplied : isApplied) return false;
    }

    // A grouped card matches a region when any of its copies does.
    if (filters.country && !matchesLocation([job.location, ...(job.group_locations ?? [])].join('; '), filters.country)) return false;

    if (filters.dateFrom || filters.dateTo) {
      const postedDate = toLocalDay(job.posted_at);
      if (!postedDate || (filters.dateFrom && postedDate < filters.dateFrom) || (filters.dateTo && postedDate > filters.dateTo)) return false;
    }

    const query = filters.search.trim().toLowerCase();
    if (query) {
      const searchable = [job.title, job.company, job.location, job.tags || '', job.description || ''];
      if (!searchable.some((value) => value.toLowerCase().includes(query))) return false;
    }

    return true;
  }), [jobs, filters, applied, hidden]);

  // What the hidden companies would have added: lets the person see what is being left out, and why.
  const hiddenRows = useMemo(() => {
    const counts = new Map<string, { name: string; count: number }>();
    for (const job of jobs) {
      if (!isHidden(hidden, job.company) || appliedAtFor(job, applied)) continue;
      const entry = counts.get(companyKey(job.company)) ?? { name: job.company, count: 0 };
      entry.count += 1;
      counts.set(companyKey(job.company), entry);
    }
    // A company hidden before it appears in this snapshot still shows, so it can be brought back.
    for (const key of Object.keys(hidden)) if (!counts.has(key)) counts.set(key, { name: key, count: 0 });
    return [...counts.entries()].map(([key, v]) => ({ key, ...v })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [jobs, hidden, applied]);
  const hiddenAway = hiddenRows.reduce((n, r) => n + r.count, 0);

  // `jobs` is already newest-first and Array.sort is stable, so equal scores stay in date order.
  const rankedJobs = useMemo(
    () => (filters.sort === 'score' ? [...filteredJobs].sort((a, b) => fitOf(b) - fitOf(a)) : filters.sort === 'learned' ? [...filteredJobs].sort((a, b) => (b.learned ?? -1) - (a.learned ?? -1) || fitOf(b) - fitOf(a)) : filteredJobs),
    [filteredJobs, filters.sort],
  );

  const gridRef = useRef<HTMLDivElement>(null);
  useFlipList(gridRef, rankedJobs.map(ratingKey), filters.sort);

  const locationOptions = useMemo(() => getLocationFilterOptions(jobs), [jobs]);

  // A country from an old link or saved view that the data no longer has would leave the select blank
  // and the list empty: fall back to all locations once the data is in.
  useEffect(() => {
    if (loading || !jobs.length || !filters.country) return;
    const known = locationOptions.some((g) => g.continent === filters.country || g.countries.includes(filters.country));
    if (!known) setFilters((current) => ({ ...current, country: '' }));
  }, [loading, jobs.length, locationOptions, filters.country]);
  const verdictCounts = useMemo(() => ({
    all: jobs.length,
    relevant: jobs.filter((job) => job.verdict !== 'no').length,
    strong: jobs.filter((job) => job.verdict === 'strong').length,
    fair: jobs.filter((job) => job.verdict === 'fair').length,
    weak: jobs.filter((job) => job.verdict === 'weak').length,
    no: jobs.filter((job) => job.verdict === 'no').length,
    unjudged: jobs.filter((job) => !job.verdict).length,
  }), [jobs]);

  /** Rows the extractor has not reached yet; the metadata filters keep them. */
  const unenriched = useMemo(() => jobs.filter((job) => !job.extraction_model).length, [jobs]);

  const clearFilters = () => setFilters(initialFilters);
  // Keep the address bar (and this device's last view) in step with the filters.
  useEffect(() => saveFilters(filters, initialFilters), [filters]);
  const today = toLocalDay(new Date().toISOString());
  const showingToday = filters.dateFrom === today && filters.dateTo === today;
  const hasActiveFilters = filters.search || filters.verdict !== 'relevant' || filters.country || filters.dateFrom || filters.dateTo || filters.remoteOnly || filters.newOnly || filters.applied !== 'all' || filters.directOnly || filters.payOnly || filters.maxYears !== '' || filters.sort !== 'newest';

  return (
    <div className="app-shell min-h-screen bg-canvas text-ink">
      <Header />

      <main className="mx-auto max-w-[1480px] bg-surface px-4 py-6 sm:px-8 lg:px-10 lg:py-9 xl:my-8">
        <section className="mb-7 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="mb-2 text-xs font-medium tracking-wide text-ink-soft">Your next move starts here</p>
            <h2 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">Find your next role</h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-ink-soft">Fresh software roles, matched privately against your profile.</p>
          </div>
          <div className="flex gap-3 text-sm">
            <div className="rounded-xl border border-line bg-surface px-4 py-3">
              <span className="block text-xl font-semibold tabular-nums"><CountUp value={filteredJobs.length} /></span>
              <span className="text-xs text-ink-soft">{hasActiveFilters ? `of ${jobs.length} roles` : 'roles found'}</span>
            </div>
            <div className="rounded-xl border border-line bg-surface px-4 py-3">
              <span className="block text-xl font-semibold tabular-nums"><CountUp value={filteredJobs.filter((job) => job.verdict === 'strong').length} /></span>
              <span className="text-xs text-ink-soft">strong matches</span>
            </div>
          </div>
        </section>

        {showActivity && <ActivityPanel jobs={jobs} appliedAtByKey={applied} />}

        <FilterBar
          filters={filters}
          onChange={setFilters}
          locationOptions={locationOptions}
        />

        <div className="mt-8 grid grid-cols-1 items-start gap-6 lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[260px_minmax(0,1fr)]">
          {/* On lg+ this panel is taller than a laptop viewport, so it gets its
              own bounded scroll region: a wheel over the filters moves the
              filters (overscroll-contain stops it leaking into the postings),
              and every control stays reachable without scrolling the list. */}
          <aside className="filter-sidebar rounded-2xl border border-line bg-surface p-5 lg:sticky lg:top-24 lg:max-h-[calc(100dvh-8rem)] lg:overflow-y-auto lg:overscroll-contain" aria-label="Job filters">
            <div className="mb-5 flex items-center justify-between">
              <h3 className="text-lg font-semibold">Filters</h3>
              <button type="button" onClick={clearFilters} className="text-xs text-ink-soft underline-offset-4 hover:underline">Clear all</button>
            </div>
            <button
              type="button"
              onClick={() => setShowActivity((v) => !v)}
              aria-pressed={showActivity}
              className={`mb-5 w-full rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors ${showActivity ? 'bg-ink text-surface' : 'bg-brand text-ink hover:brightness-95'}`}
            >
              {showActivity ? 'Hide activity' : 'Show activity'}
            </button>
            <div className="space-y-5">
              <fieldset>
                <legend className="mb-3 text-sm font-semibold">Match</legend>
                <div className="space-y-2.5">
                  {([
                    ['all', 'All roles'], ['relevant', 'Hide rejected'], ['strong', 'Strong match'], ['fair', 'Fair match'], ['weak', 'Weak match'], ['no', 'Pass'], ['unjudged', 'Not reviewed'],
                  ] as const).filter(([value]) => value !== 'no' || verdictCounts.no > 0).map(([value, label]) => (
                    <label key={value} className="flex cursor-pointer items-center justify-between gap-2 text-sm text-ink-soft hover:text-ink">
                      <span className="flex items-center gap-2"><input type="radio" name="verdict" value={value} checked={filters.verdict === value} onChange={() => setFilters({ ...filters, verdict: value })} />{label}</span>
                      <span className="text-xs tabular-nums text-ink-faint">{verdictCounts[value]}</span>
                    </label>
                  ))}
                </div>
                {rejectedCount > 0 && <p className="mt-3 text-xs text-ink-faint">{rejectedCount} roles the judge rejected are not listed.</p>}
              </fieldset>

              <div className="border-t border-line pt-5">
                <label className="flex cursor-pointer items-center justify-between gap-3 text-sm font-medium">
                  <span>Remote roles</span>
                  <input type="checkbox" checked={filters.remoteOnly} onChange={(event) => setFilters({ ...filters, remoteOnly: event.target.checked })} />
                </label>
                <label className="mt-4 flex cursor-pointer items-center justify-between gap-3 text-sm font-medium">
                  <span>New to JobHopper <span className="text-xs font-normal text-ink-faint">(first seen ≤3 days)</span></span>
                  <input type="checkbox" checked={filters.newOnly} onChange={(event) => setFilters({ ...filters, newOnly: event.target.checked })} />
                </label>
                <label className="mt-4 flex cursor-pointer items-center justify-between gap-3 text-sm font-medium">
                  <span>Product companies <span className="text-xs font-normal text-ink-faint">(skips consultancies, recruiters, public sector)</span></span>
                  <input type="checkbox" checked={filters.directOnly} onChange={(event) => setFilters({ ...filters, directOnly: event.target.checked })} />
                </label>
                <label className="mt-4 flex cursor-pointer items-center justify-between gap-3 text-sm font-medium">
                  <span>Pay stated <span className="text-xs font-normal text-ink-faint">(skips postings with no salary)</span></span>
                  <input type="checkbox" checked={filters.payOnly} onChange={(event) => setFilters({ ...filters, payOnly: event.target.checked })} />
                </label>
                <label className="mt-4 block text-sm font-medium" htmlFor="years-filter">Max years required</label>
                <select
                  id="years-filter"
                  value={filters.maxYears}
                  onChange={(event) => setFilters({ ...filters, maxYears: event.target.value })}
                  className="mt-2 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
                >
                  <option value="">Any</option>
                  <option value="2">2 or fewer</option>
                  <option value="3">3 or fewer</option>
                  <option value="5">5 or fewer</option>
                  <option value="8">8 or fewer</option>
                </select>
                {unenriched > 0 && (
                  <p className="mt-2 text-xs text-ink-faint">
                    {unenriched} role{unenriched === 1 ? '' : 's'} not analysed yet — unknown values stay visible.
                  </p>
                )}
                <label className="mt-4 block text-sm font-medium" htmlFor="applied-filter">Applications</label>
                <select
                  id="applied-filter"
                  value={filters.applied}
                  onChange={(event) => setFilters({ ...filters, applied: event.target.value as FilterState['applied'] })}
                  className="mt-2 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
                >
                  <option value="all">All roles</option>
                  <option value="applied">Applied only</option>
                  <option value="not">Not applied yet</option>
                </select>
              </div>

              <fieldset className="border-t border-line pt-5">
                <legend className="mb-2 text-sm font-semibold">Date posted</legend>
                <button
                  type="button"
                  onClick={() => setFilters({ ...filters, dateFrom: showingToday ? '' : today, dateTo: showingToday ? '' : today })}
                  aria-pressed={showingToday}
                  className={`mb-3 w-full rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${showingToday ? 'border-ink bg-ink text-surface' : 'border-line bg-surface text-ink-soft hover:text-ink'}`}
                >
                  {showingToday ? 'Showing today' : 'Posted today'}
                </button>
                <label className="mb-2 block text-xs text-ink-soft" htmlFor="date-from">From</label>
                <input id="date-from" type="date" value={filters.dateFrom} onChange={(event) => setFilters({ ...filters, dateFrom: event.target.value })} className="mb-3 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm" />
                <label className="mb-2 block text-xs text-ink-soft" htmlFor="date-to">To</label>
                <input id="date-to" type="date" value={filters.dateTo} onChange={(event) => setFilters({ ...filters, dateTo: event.target.value })} className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm" />
              </fieldset>
            </div>
          </aside>

          <section aria-label="Job results" className="min-w-0">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold">Open roles <span className="ml-1 text-sm font-normal text-ink-soft">({filteredJobs.length})</span></h3>
                <p className="mt-1 text-xs text-ink-soft">Showing {filteredJobs.length} of {jobs.length - hiddenAway} · {filters.sort === 'score' ? 'best fit first' : filters.sort === 'learned' ? 'learned order first' : 'newest first'}</p>
                {hiddenRows.length > 0 && (
                  <div className="mt-1 text-xs text-ink-soft">
                    <button type="button" onClick={() => setShowHidden((v) => !v)} aria-expanded={showHidden} className="underline decoration-dotted underline-offset-2 hover:text-ink">
                      {hiddenRows.length} {hiddenRows.length === 1 ? 'company' : 'companies'} hidden by you ({hiddenAway} postings)
                    </button>
                    {showHidden && (
                      <ul className="mt-1 flex flex-wrap gap-1.5">
                        {hiddenRows.map((row) => (
                          <li key={row.key}>
                            <button type="button" onClick={() => toggleCompany(row.name)} aria-label={`Show ${row.name} again`} title="Hidden because you chose to; click to bring it back" className="rounded-md border border-line bg-surface px-2 py-1 hover:text-ink">
                              {row.name}{row.count > 0 ? ` · ${row.count}` : ''} <span aria-hidden="true">✕</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {prepProbed && prepBase === null && (
                  <p className="mt-1 text-xs text-ink-faint">Auto-fill runs on your machine: start <code className="rounded bg-white/70 px-1">jobhopper ui</code> to enable it.</p>
                )}
              </div>
              {answers > 0 && <button type="button" onClick={downloadRatings} className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink-soft hover:text-ink">Download ratings ({answers})</button>}
              {votes > 0 && <button type="button" onClick={downloadFeedback} className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink-soft hover:text-ink">Download feedback ({votes})</button>}
              <label className="flex items-center gap-2 text-xs text-ink-soft">
                Sort
                <select value={filters.sort} onChange={(event) => setFilters({ ...filters, sort: event.target.value as FilterState['sort'] })} className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink">
                  <option value="newest">Newest</option>
                  <option value="score">Best fit</option>
                  {jobs.some((job) => job.learned != null) && <option value="learned">Learned order (experimental)</option>}
                </select>
              </label>
              {hasActiveFilters && <button type="button" onClick={clearFilters} className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink-soft hover:text-ink"><SlidersHorizontal className="h-3.5 w-3.5" /> Clear filters</button>}
            </div>

            <p role="status" className="sr-only">{loading ? 'Loading roles…' : `${filteredJobs.length} roles shown`}</p>
            {loading ? (
              <LoadingBoard />
            ) : filteredJobs.length > 0 ? (
              <div ref={gridRef} className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {rankedJobs.map((job, index) => <JobCard key={`${job.source}-${job.external_id}`} job={job} index={index} appliedAt={effectiveAppliedAt(job)} onApplyClick={setToastJob} prepAvailable={prepBase !== null} prepState={prepStateFor(job)} onPrep={setPrepJob} onToggleApplied={toggleApplied} onHideCompany={toggleCompany} thumb={feedback[feedbackKey(job)]} onThumb={rateJob} onOpen={openJob} askReason={asks[ratingKey(job)] ?? null} rating={ratings[ratingKey(job)]} onRate={rateVerdict} />)}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-line-strong bg-surface p-12 text-center">
                <Inbox className="inbox-wiggle mx-auto mb-3 h-8 w-8 text-ink-faint" />
                <p className="text-sm font-medium">Nothing here, and I looked everywhere</p>
                <p className="mt-1 text-sm text-ink-soft">These filters are a little too picky. Loosen one, or clear them all.</p>
                <button type="button" onClick={clearFilters} className="mt-4 rounded-lg bg-ink px-4 py-2 text-sm font-medium text-surface">Clear filters</button>
              </div>
            )}
          </section>
        </div>
      </main>

      <footer className="mt-8 border-t border-line bg-surface/60 py-5 text-center text-xs text-ink-faint">
        <span className="font-display font-medium text-ink-soft">JobHopper</span> · Local data stays on your machine
      </footer>

      <AnimatePresence>
        {prepJob && prepBase !== null && (
          <PrepDialog
            key={prepKey(prepJob)}
            job={prepJob}
            base={prepBase}
            onClose={() => setPrepJob(null)}
            onRun={prepFinished}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {justHid && (
          <div role="status" className="fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-line bg-surface px-4 py-2 text-sm shadow-lg">
            <span>Hid {justHid}</span>
            <button type="button" onClick={() => toggleCompany(justHid)} className="font-medium underline underline-offset-2">Undo</button>
          </div>
        )}
        {toastJob && (
          <ApplyToast
            key={appliedKey(toastJob)}
            job={toastJob}
            onConfirm={() => { markApplied(toastJob); setToastJob(null); }}
            onDismiss={() => setToastJob(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

export default App;