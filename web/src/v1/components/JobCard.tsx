import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ExternalLink, ChevronDown, ThumbsUp, ThumbsDown, MapPin, Calendar, Sparkles, Tag, Check, Loader2, Wand2, EyeOff } from 'lucide-react';
import type { Job } from '../../types';
import type { Thumb } from '../../utils/feedback';
import { ratingKey, RATINGS, ASK_TEXT, type AskReason, type Rating, type RatingEntry } from '../../utils/calibrationPrompt';
import { VerdictBadge } from './VerdictBadge';
import { CompanyMark } from './CompanyMark';
import { isNewJob } from '../../utils';
import { relativeAge } from '../../utils/cardFacts';
import { fitChips, type ChipTone } from '../../utils/fitChips';

interface JobCardProps {
  job: Job;
  index: number;
  /** ISO date the user marked this job applied, if any. */
  appliedAt?: string | null;
  /** Fired when the Apply link is clicked (opens the posting in a new tab). */
  onApplyClick?: (job: Job) => void;
  /** True when a local `jobhopper ui` server answered the bridge probe. */
  prepAvailable?: boolean;
  /** 'ready' = a tailored CV exists, 'running' = a prep run is in flight. */
  prepState?: 'none' | 'ready' | 'running' | 'waiting' | 'submitted';
  /** Fired when the Auto-fill button is clicked. */
  onPrep?: (job: Job) => void;
  /** Marks the job applied, or clears a mark made on this device. */
  onToggleApplied: (job: Job) => void;
  /** Hides every posting of this company on this device. */
  onHideCompany: (company: string) => void;
  /** This device's 👍/👎 on the job, if any. */
  thumb?: Thumb;
  onThumb: (job: Job, thumb: Thumb) => void;
  /** Opened Details: lets the page decide whether this card asks for calibration. */
  onOpen: (job: Job) => void;
  /** Why this card asks "was the verdict right?", or null. */
  askReason: AskReason | null;
  /** This device's answer, if given. */
  rating?: RatingEntry;
  onRate: (job: Job, rating: Rating, note: string) => void;
}

const cardTints = ['card-tint-blue', 'card-tint-mint', 'card-tint-pink', 'card-tint-lilac', 'card-tint-slate', 'card-tint-peach'];

const TONE: Record<ChipTone, string> = { good: 'bg-mint/70', warn: 'bg-butter/80', neutral: 'bg-white/65' };

export const JobCard: React.FC<JobCardProps> = ({ job, index, appliedAt, onApplyClick, prepAvailable, prepState = 'none', onPrep, onToggleApplied, onHideCompany, thumb, onThumb, onOpen, askReason, rating, onRate }) => {
  const [expanded, setExpanded] = useState(false);
  const tint = cardTints[index % cardTints.length];
  const isNewRow = isNewJob(job);
  const chips = fitChips(job);
  // Extracted skills beat the adapter's comma string: they are normalized and
  // only present when the posting actually names them. Guard the array: a
  // malformed row (JSON string) must degrade this card, not blank the board.
  const skills = Array.isArray(job.skills) ? job.skills : [];
  // A board that dates nothing (SuccessFactors, Pinpoint) shows when we first saw the posting, labelled as that.
  const posted = relativeAge(job.posted_at);
  const seenText = posted ? '' : relativeAge(job.first_seen);
  const ageAt = posted ? job.posted_at : job.first_seen;
  const age = ageAt && (posted || seenText) ? { at: ageAt, text: posted || seenText, seen: !posted, full: new Date(ageAt).toLocaleString() } : null;
  const keywords = skills.length ? skills : (job.tags || '').split(',').map((t) => t.trim()).filter(Boolean);

  return (
    <motion.article
      data-flip-id={ratingKey(job)}
      className={`job-card group ${tint} flex min-h-[320px] flex-col overflow-hidden rounded-2xl border border-black/5 p-5 transition-shadow hover:shadow-md sm:p-6`}
    >
      <div className="mb-5 flex items-start justify-between gap-3">
        <div className="company-mark flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/85 text-ink shadow-sm" aria-hidden="true">
          <CompanyMark key={job.logo ?? ''} company={job.company} logo={job.logo} />
        </div>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2 [&>span]:whitespace-nowrap">
          <VerdictBadge verdict={job.verdict} score={job.score} thin={job.thin_description} />
          {isNewRow && (
            <span className="inline-flex items-center gap-1 rounded-full bg-butter px-2.5 py-1 text-[11px] font-semibold text-ink" title={`First seen ${new Date(job.first_seen!).toLocaleDateString()}`}>
              New
            </span>
          )}
          {job.employer_class && job.employer_class !== 'product' && job.employer_class !== 'other' && (
            <span className="inline-flex items-center rounded-full bg-white/70 px-2.5 py-1 text-[11px] font-semibold capitalize text-ink" title="Employer class, decided once per company">
              <span className="sr-only">Employer class: </span>{job.employer_class}
            </span>
          )}
          {appliedAt && (
            <span className="chip-pop inline-flex items-center gap-1 rounded-full bg-mint px-2.5 py-1 text-[11px] font-semibold text-ink" title={`Marked applied ${new Date(appliedAt).toLocaleDateString()}`}>
              <Check className="h-3 w-3" /> Applied
            </span>
          )}
          {prepState === 'ready' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-white/85 px-2.5 py-1 text-[11px] font-semibold text-ink" title="Tailored CV and cover letter saved locally">
              <Sparkles className="h-3 w-3" /> CV ready
            </span>
          )}
          {prepState === 'waiting' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-butter px-2.5 py-1 text-[11px] font-semibold text-ink" title="The filled form is open in a browser window, waiting for you">
              <Loader2 className="h-3 w-3 animate-spin" /> Waiting for you
            </span>
          )}
          {prepState === 'submitted' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-mint px-2.5 py-1 text-[11px] font-semibold text-ink" title="Submitted in the review window">
              <Check className="h-3 w-3" /> Submitted
            </span>
          )}
        </div>
      </div>

      <h3 className="text-lg font-semibold leading-snug tracking-tight text-ink">{job.title}</h3>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-soft">
        <span className="font-medium text-ink">{job.company}</span>
        <span aria-hidden="true">·</span>
        <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{job.location}</span>
        {job.group_locations && job.group_locations.length > 1 && (
          <span className="rounded-full bg-white/70 px-2 py-0.5 text-[11px] font-medium text-ink-soft" title={`Also posted in:\n${job.group_locations.join('\n')}\n\nThe verdict shown is the best across these copies.`}>
            +{job.group_locations.length - 1} more
          </span>
        )}
      </div>

      <div className="mt-4 flex flex-wrap gap-2 text-xs text-ink-soft">
        {job.workplace_type && <span className="rounded-md bg-white/65 px-2.5 py-1.5">{job.workplace_type}</span>}
        {job.employment_type && <span className="rounded-md bg-white/65 px-2.5 py-1.5">{job.employment_type}</span>}
        {age && <time dateTime={age.at} title={`${age.seen ? 'First seen' : 'Posted'} ${age.full}`} className="inline-flex items-center gap-1 rounded-md bg-white/65 px-2.5 py-1.5"><Calendar className="h-3 w-3" aria-hidden="true" />{age.seen ? `First seen ${age.text.toLowerCase()}` : age.text}</time>}
      </div>

      <ul className="mt-2 flex flex-wrap gap-1.5 text-[11px]" aria-label="Quick read">
        {chips.map((chip) => (
          <li key={`${chip.facet}-${chip.label}`} title={chip.title} className={`rounded-md px-2 py-1 font-medium text-ink ${TONE[chip.tone]}`}>
            <span className="sr-only">{chip.facet}: </span>{chip.label}
          </li>
        ))}
      </ul>

      {keywords.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Skills and keywords">
        <Tag className="mr-0.5 h-3.5 w-3.5 self-center text-ink-faint" />
        {keywords.slice(0, 4).map((tag) => <span key={tag} className="rounded-md bg-white/55 px-2 py-1 text-[11px] text-ink-soft">{tag}</span>)}
      </div>}

      <div className="mt-auto pt-6">
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
          <button
            type="button"
            onClick={() => {
              if (!expanded) onOpen(job);
              setExpanded(!expanded);
            }}
            aria-expanded={expanded}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-ink/50 bg-white/25 px-3 text-sm font-medium text-ink transition-colors hover:bg-white/65"
          >
            Details
            <ChevronDown className={`h-4 w-4 transition-transform ${expanded ? 'rotate-180' : ''}`} />
          </button>
          {job.url && <a href={job.url} target="_blank" rel="noopener noreferrer" onClick={() => onApplyClick?.(job)} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-ink px-3 text-sm font-medium text-white transition-opacity hover:opacity-85">
            Apply <ExternalLink className="h-3.5 w-3.5" />
          </a>}
        </div>

        <button
          type="button"
          onClick={() => onPrep?.(job)}
          disabled={!prepAvailable || prepState === 'running' || prepState === 'waiting'}
          title={
            !prepAvailable
              ? 'Auto-fill runs on your machine. Start `jobhopper ui` to enable it.'
              : 'Tailor the CV, write the cover letter and open the filled form in your browser — you click Submit'
          }
          className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-ink/25 bg-white/20 px-3 text-sm font-medium text-ink transition-colors hover:bg-white/55 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-white/20"
        >
          {prepState === 'running' || prepState === 'waiting' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
          {prepState === 'running'
            ? 'Preparing application…'
            : prepState === 'waiting'
              ? 'Waiting for you to submit…'
              : 'Auto-fill & apply'}
        </button>

        {/* Hidden until hover/focus; always shown on touch, and a given thumb stays visible. Undo on a snapshot mark clears it on this device only. */}
        <div className="mt-2 flex items-center gap-2">
          <button
            type="button"
            onClick={() => onToggleApplied(job)}
            aria-pressed={Boolean(appliedAt)}
            className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-medium text-ink-soft opacity-0 transition-opacity hover:bg-white/55 group-hover:opacity-100 group-focus-within:opacity-100 [@media(any-hover:none)]:opacity-100"
          >
            <Check className="h-3.5 w-3.5" /> {appliedAt ? 'Undo applied' : 'Mark as applied'}
          </button>
          <button
            type="button"
            onClick={() => onHideCompany(job.company)}
            title={`Hide every posting from ${job.company}; bring it back from the Hidden list`}
            className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-medium text-ink-soft opacity-0 transition-opacity hover:bg-white/55 group-hover:opacity-100 group-focus-within:opacity-100 [@media(any-hover:none)]:opacity-100"
          >
            <EyeOff className="h-3.5 w-3.5" /> Hide company
          </button>
          <div className="ml-auto flex items-center gap-1" role="group" aria-label="Rate this match">
            {(['up', 'down'] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => onThumb(job, value)}
                aria-pressed={thumb === value}
                aria-label={value === 'up' ? 'Good match' : 'Poor match'}
                className={`inline-flex h-9 w-9 items-center justify-center rounded-xl transition-opacity hover:bg-white/55 [@media(any-hover:none)]:h-11 [@media(any-hover:none)]:w-11 ${thumb === value ? 'chip-pop bg-white/70 text-ink opacity-100' : 'text-ink-soft opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(any-hover:none)]:opacity-100'}`}
              >
                {value === 'up' ? <ThumbsUp className="h-4 w-4" /> : <ThumbsDown className="h-4 w-4" />}
              </button>
            ))}
          </div>
        </div>

        <AnimatePresence initial={false}>
          {expanded && <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.18 }} className="overflow-hidden">
            <div className="mt-4 space-y-3 border-t border-ink/10 pt-4">
              {job.reasoning && <div className="rounded-xl bg-white/60 p-3 text-sm leading-6 text-ink-soft">
                <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-ink"><Sparkles className="h-3.5 w-3.5" />Private profile match</div>
                <p>{job.reasoning}</p>
              </div>}
              {job.verdict && (askReason || rating) && (
                <fieldset className="rounded-xl border border-ink/15 bg-white/45 p-3 text-sm text-ink-soft">
                  <legend className="px-1 text-xs font-semibold text-ink">Help calibrate</legend>
                  <p className="mb-2" role="status">{rating ? 'Thanks, your answer is saved.' : ASK_TEXT[askReason!]} The judge said <strong className="text-ink">{job.verdict}</strong>{typeof job.score === 'number' ? ` (${job.score})` : ''}. Should it be:</p>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Your verdict">
                    {RATINGS.map((value) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={rating?.rating === value}
                        onClick={() => onRate(job, value, rating?.note ?? '')}
                        className={`min-h-11 rounded-lg px-3 text-xs font-medium capitalize ${rating?.rating === value ? 'bg-ink text-white' : 'bg-white/70 text-ink hover:bg-white'}`}
                      >
                        {value === job.verdict ? `${value} (agree)` : value}
                      </button>
                    ))}
                  </div>
                  {rating && (
                    <input
                      type="text"
                      key={rating.at}
                      defaultValue={rating.note}
                      aria-label="Why (optional)"
                      placeholder="Why? (optional)"
                      onBlur={(event) => event.target.value !== rating.note && onRate(job, rating.rating, event.target.value)}
                      className="mt-2 w-full rounded-lg border border-ink/15 bg-white/70 px-3 py-2 text-xs text-ink"
                    />
                  )}
                </fieldset>
              )}
              <div className="max-h-64 overflow-y-auto whitespace-pre-wrap text-sm leading-6 text-ink-soft">{job.description || 'No detailed description available.'}</div>
            </div>
          </motion.div>}
        </AnimatePresence>
      </div>
    </motion.article>
  );
};