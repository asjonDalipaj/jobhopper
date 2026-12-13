import React, { useLayoutEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ExternalLink, ChevronDown, ThumbsUp, ThumbsDown, MapPin, Calendar, Sparkles, Tag, Check, Loader2, Wand2, EyeOff } from 'lucide-react';
import type { Job } from '../types';
import type { Thumb } from '../utils/feedback';
import { ratingKey, RATINGS, ASK_TEXT, type AskReason, type Rating, type RatingEntry } from '../utils/calibrationPrompt';
import { VerdictBadge } from './VerdictBadge';
import { CompanyMark } from './CompanyMark';
import { isNewJob } from '../utils';
import { plainText } from '../utils/plainText';
import { relativeAge, metaPills } from '../utils/cardFacts';
import { fitChips, type ChipTone, type FitChip } from '../utils/fitChips';
import { cardTint } from '../utils/cardTint';
import { hashString } from '../utils/stickers';
import { stickerUrl } from '../utils/stickerUrl';
import { MOMENT, celebrate, celebrationPose, isFreshMark } from '../utils/appliedMoment';

interface JobCardProps {
  job: Job;
  /** Sticker pose for this card (already spaced out by the page), or null. */
  sticker?: number | null;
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

const TONE: Record<ChipTone, string> = { good: 'bg-mint text-ink-fixed', warn: 'bg-sun text-ink-fixed', neutral: 'bg-surface-well text-ink' };
/** What each fit facet is called when read aloud. */
const FACET_WORDS: Record<FitChip['facet'], string> = { Real: 'Employer', Reachable: 'Location', Right: 'Level', Rewarding: 'Pay', Effort: 'Application effort' };
/** Why a role is marked New: the date isNewJob actually went by. */
function newTitle(job: Job) {
  const posted = job.posted_at && Number.isFinite(Date.parse(job.posted_at)) && Date.parse(job.posted_at) <= Date.now() + 864e5;
  return posted ? `Posted ${new Date(job.posted_at!).toLocaleDateString()}` : `First seen ${new Date(job.first_seen!).toLocaleDateString()}`;
}
const PILL = 'inline-flex max-w-full items-center gap-1 truncate rounded-full px-2.5 py-1 text-xs font-bold';
const ACTION = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-extrabold transition-transform hover:-translate-y-0.5';

export const JobCard: React.FC<JobCardProps> = ({ job, sticker, appliedAt, onApplyClick, prepAvailable, prepState = 'none', onPrep, onToggleApplied, onHideCompany, thumb, onThumb, onOpen, askReason, rating, onRate }) => {
  const [expanded, setExpanded] = useState(false);
  const card = useRef<HTMLElement>(null);
  const band = useRef<HTMLDivElement>(null);
  const wash = useRef<HTMLDivElement>(null);
  const markButton = useRef<HTMLButtonElement>(null);
  const spare = useRef<HTMLImageElement>(null);
  const wasApplied = useRef(appliedAt);
  const warmSticker = () => { if (spare.current) spare.current.loading = 'eager'; };
  const poseKey = ratingKey(job);
  const company = job.company;

  // The "I applied" moment, played when this card goes from not applied to applied just now (never on load,
  // paging, or a snapshot syncing later). It works on the DOM directly, before paint, so the band can keep its
  // old colour while the pink spreads over it; reduced motion keeps only the plain colour change.
  useLayoutEffect(() => {
    const before = wasApplied.current;
    wasApplied.current = appliedAt;
    const bandEl = band.current, washEl = wash.current, cardEl = card.current, markEl = markButton.current;
    if (before || !appliedAt || !isFreshMark(appliedAt) || !bandEl || !washEl || !cardEl) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const bandBox = bandEl.getBoundingClientRect();
    const from = (markEl ?? cardEl).getBoundingClientRect();
    const x = from.left + from.width / 2 - bandBox.left;
    const y = from.top + from.height / 2 - bandBox.top;
    const reach = Math.hypot(Math.max(x, bandBox.width - x), Math.max(y, bandBox.height - y)) + 8;
    // Keep the old colour on the band until the pink has covered it.
    bandEl.style.setProperty('--face', `var(--${cardTint(company)})`);
    washEl.hidden = false;
    const spread = washEl.animate(
      [{ clipPath: `circle(0px at ${x}px ${y}px)` }, { clipPath: `circle(${reach}px at ${x}px ${y}px)` }],
      { duration: MOMENT.washMs, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
    );
    spread.onfinish = () => { bandEl.style.removeProperty('--face'); washEl.hidden = true; };

    cardEl.classList.add('card-party');
    markEl?.classList.add('squish', 'drawing');
    const spareImg = spare.current;
    if (spareImg) spareImg.hidden = false;
    const hopping = cardEl.querySelector('[data-sticker]');
    hopping?.classList.add('sticker-hop');
    const cancelConfetti = celebrate((() => {
      const box = cardEl.getBoundingClientRect();
      return { x: (box.left + box.width / 2) / window.innerWidth, y: (box.top + box.height / 2) / window.innerHeight };
    })());
    const done = window.setTimeout(() => {
      cardEl.classList.remove('card-party');
      markEl?.classList.remove('squish', 'drawing');
      hopping?.classList.remove('sticker-hop');
      if (spareImg) spareImg.hidden = true;
    }, MOMENT.totalMs);
    return () => {
      window.clearTimeout(done);
      cancelConfetti();
      spread.cancel();
      bandEl.style.removeProperty('--face');
      washEl.hidden = true;
      cardEl.classList.remove('card-party');
      markEl?.classList.remove('squish', 'drawing');
      hopping?.classList.remove('sticker-hop');
      if (spareImg) spareImg.hidden = true;
    };
  }, [appliedAt, company, poseKey]);
  const face = appliedAt ? 'face-gum' : `face-${cardTint(job.company)}`;
  const tilt = (hashString(ratingKey(job)) % 11) - 5;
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
      ref={card}
      data-flip-id={ratingKey(job)}
      tabIndex={-1}
      className="job-card group relative flex min-h-[320px] flex-col overflow-hidden rounded-[26px] border-2 border-line bg-surface shadow-[0_12px_30px_rgba(43,34,48,0.1)]"
    >
      <div ref={band} className={`${face} relative grid h-[76px] place-items-center overflow-hidden sm:h-28 bg-[var(--face)] text-ink-fixed`}>
        <div ref={wash} hidden aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gum" />
        {typeof sticker === 'number' && (
          <img data-sticker src={stickerUrl(sticker)} alt="" aria-hidden="true" loading="lazy" decoding="async" className="pointer-events-none absolute bottom-0 left-3 w-14 sm:w-[72px]" style={{ transform: `rotate(${tilt}deg)` }} />
        )}
        {typeof sticker !== 'number' && <img data-sticker ref={spare} hidden src={stickerUrl(celebrationPose(poseKey))} loading="lazy" alt="" aria-hidden="true" decoding="async" className="pointer-events-none absolute bottom-0 left-3 w-14 sm:w-[72px]" />}
        <div className="company-mark grid h-12 w-12 place-items-center sm:h-[60px] sm:w-[60px] overflow-hidden rounded-[18px] bg-white text-ink-fixed shadow-[0_6px_14px_rgba(43,34,48,0.16)]" aria-hidden="true">
          <CompanyMark key={job.logo ?? ''} company={job.company} logo={job.logo} />
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-2 px-5 pb-5 pt-3.5">
        <div className="break-words text-[13px] font-bold text-ink-soft">{job.company}</div>
        <h3 className="break-words font-display text-[21px] font-bold leading-[1.1] tracking-[-0.02em] text-ink [overflow-wrap:anywhere]">{job.title}</h3>

        <div className="flex flex-wrap items-center gap-2 [&>span]:whitespace-nowrap">
          {typeof job.score === 'number' && <span className="font-display text-[34px] font-extrabold leading-none tracking-[-0.04em] text-ink" title="Fit score, 0-100">{job.score}</span>}
          <VerdictBadge verdict={job.verdict} thin={job.thin_description} score={job.score} />
          {isNewRow && <span className={`${PILL} bg-sun text-ink-fixed`} title={newTitle(job)}>New</span>}
          {job.employer_class && job.employer_class !== 'product' && job.employer_class !== 'other' && (
            <span className={`${PILL} bg-surface-well capitalize text-ink`} title="Employer class, decided once per company"><span className="sr-only">Employer class: </span>{job.employer_class}</span>
          )}
          {appliedAt && <span className={`chip-pop ${PILL} bg-gum text-ink-fixed`} title={`Marked applied ${new Date(appliedAt).toLocaleDateString()}`}><Check className="h-3 w-3" aria-hidden="true" /> Applied</span>}
          {prepState === 'ready' && <span className={`${PILL} bg-surface-well text-ink`} title="Tailored CV and cover letter saved locally"><Sparkles className="h-3 w-3" aria-hidden="true" /> CV ready</span>}
          {prepState === 'waiting' && <span className={`${PILL} bg-sun text-ink-fixed`} title="The filled form is open in a browser window, waiting for you"><Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> Waiting for you</span>}
          {prepState === 'submitted' && <span className={`${PILL} bg-mint text-ink-fixed`} title="Submitted in the review window"><Check className="h-3 w-3" aria-hidden="true" /> Submitted</span>}
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-soft">
          <span className="inline-flex items-center gap-1 break-words"><MapPin className="h-3.5 w-3.5" aria-hidden="true" />{job.location}</span>
          {job.group_locations && job.group_locations.length > 1 && (
            <span className="rounded-full bg-surface-well px-2 py-0.5 text-[11px] font-bold text-ink-soft" title={`Also posted in:\n${job.group_locations.join('\n')}\n\nThe verdict shown is the best across these copies.`}>
              +{job.group_locations.length - 1} more
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5 text-xs font-bold text-ink-soft">
          {metaPills(job, chips.map((chip) => chip.label)).map((label) => <span key={label} className="rounded-full bg-surface-well px-2.5 py-1">{label}</span>)}
          {age && <time dateTime={age.at} title={`${age.seen ? 'First seen' : 'Posted'} ${age.full}`} className="inline-flex items-center gap-1 rounded-full bg-surface-well px-2.5 py-1"><Calendar className="h-3 w-3" aria-hidden="true" />{age.seen ? `First seen ${age.text.toLowerCase()}` : age.text}</time>}
        </div>

        <ul className="flex flex-wrap gap-1.5 text-xs" aria-label="Quick read">
          {chips.map((chip) => (
            <li key={`${chip.facet}-${chip.label}`} title={chip.title} className={`rounded-full px-2.5 py-1 font-bold ${TONE[chip.tone]}`}>
              <span className="sr-only">{FACET_WORDS[chip.facet]}: </span>{chip.label}
            </li>
          ))}
        </ul>

        {keywords.length > 0 && <div className="flex flex-wrap gap-1.5" aria-label="Skills and keywords">
          <Tag className="mr-0.5 h-3.5 w-3.5 self-center text-ink-soft" aria-hidden="true" />
          {keywords.slice(0, 4).map((tag) => <span key={tag} className="rounded-full bg-surface-well px-2.5 py-0.5 text-xs font-bold text-ink-soft">{tag}</span>)}
        </div>}

      <div className="mt-auto pt-4">
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
          <button
            type="button"
            onClick={() => {
              if (!expanded) onOpen(job);
              setExpanded(!expanded);
            }}
            aria-expanded={expanded}
            className={`${ACTION} border-2 border-line bg-surface-well text-ink`}
          >
            Details
            <ChevronDown className={`h-4 w-4 transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
          {job.url && <a href={job.url} target="_blank" rel="noopener noreferrer" onClick={() => onApplyClick?.(job)} className={`${ACTION} border-2 border-ink bg-ink text-surface`}>
            Apply <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>}
        </div>

        <div className="mt-2 flex items-center gap-2">
          <button
            ref={markButton}
            // Fetch the celebrating sticker only when this button is about to be used, not for every card on load.
            onPointerEnter={warmSticker}
            onFocus={warmSticker}
            onTouchStart={warmSticker}
            type="button"
            onClick={() => onToggleApplied(job)}
            aria-pressed={Boolean(appliedAt)}
            className={`${ACTION} flex-1 border-2 ${appliedAt ? 'border-gum bg-gum text-ink-fixed' : 'border-line bg-surface-well text-ink'}`}
          >
            <svg viewBox="0 0 24 24" className="draw-check h-4 w-4" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg> {appliedAt ? 'Applied' : 'Mark applied'}
          </button>
          <div className="flex items-center gap-1" role="group" aria-label="Rate this match">
            {(['up', 'down'] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => onThumb(job, value)}
                aria-pressed={thumb === value}
                aria-label={value === 'up' ? 'Good match' : 'Poor match'}
                className={`inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-surface-well ${thumb === value ? 'chip-pop bg-sun text-ink-fixed' : 'text-ink-soft'}`}
              >
                {value === 'up' ? <ThumbsUp className="h-4 w-4" /> : <ThumbsDown className="h-4 w-4" />}
              </button>
            ))}
          </div>
        </div>

        {(prepAvailable || prepState !== 'none') && (
          <button
            type="button"
            onClick={() => onPrep?.(job)}
            disabled={!prepAvailable || prepState === 'running' || prepState === 'waiting'}
            title={
              !prepAvailable
                ? 'Auto-fill runs on your machine. Start `jobhopper ui` to enable it.'
                : 'Tailor the CV, write the cover letter and open the filled form in your browser — you click Submit'
            }
            className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full border-2 border-dashed border-line-strong px-4 text-sm font-bold text-ink-soft transition-colors hover:bg-surface-well disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
          >
            {prepState === 'running' || prepState === 'waiting' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Wand2 className="h-4 w-4" aria-hidden="true" />}
            {prepState === 'running'
              ? 'Preparing application…'
              : prepState === 'waiting'
                ? 'Waiting for you to submit…'
                : 'Auto-fill & apply'}
          </button>
        )}

        <AnimatePresence initial={false}>
          {expanded && <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.18 }} className="overflow-hidden">
            <div className="mt-4 space-y-3 border-t border-line pt-4">
              {job.reasoning && <div className="rounded-xl bg-surface-well p-3 text-sm leading-6 text-ink-soft">
                <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-ink"><Sparkles className="h-3.5 w-3.5" />Private profile match</div>
                <p>{job.reasoning}</p>
              </div>}
              {job.verdict && (askReason || rating) && (
                <fieldset className="rounded-xl border border-line bg-surface-well p-3 text-sm text-ink-soft">
                  <legend className="px-1 text-xs font-semibold text-ink">Help calibrate</legend>
                  <p className="mb-2" role="status">{rating ? 'Thanks, your answer is saved.' : ASK_TEXT[askReason!]} The judge said <strong className="text-ink">{job.verdict}</strong>{typeof job.score === 'number' ? ` (${job.score})` : ''}. Should it be:</p>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Your verdict">
                    {RATINGS.map((value) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={rating?.rating === value}
                        onClick={() => onRate(job, value, rating?.note ?? '')}
                        className={`min-h-11 rounded-lg px-3 text-xs font-medium capitalize ${rating?.rating === value ? 'bg-ink text-surface' : 'bg-surface-well text-ink hover:bg-line'}`}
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
                      className="mt-2 w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink"
                    />
                  )}
                </fieldset>
              )}
              <div className="max-h-64 overflow-y-auto whitespace-pre-wrap text-sm leading-6 text-ink-soft">{plainText(job.description) || 'No detailed description available.'}</div>
            </div>
          </motion.div>}
        </AnimatePresence>
      </div>
      </div>
      {/* Last in the DOM on purpose: title and actions come first for keyboard and screen-reader users; CSS puts this in the corner. */}
      <button
        type="button"
        onClick={() => onHideCompany(job.company)}
        aria-label={job.company ? `Hide ${job.company}` : 'Hide this company'}
        title={`Hide every posting from ${job.company}; bring it back from the Left out list`}
        className="absolute right-2.5 top-2.5 z-[1] grid h-11 w-11 place-items-center rounded-full bg-white/75 text-ink-fixed transition-transform hover:rotate-90 hover:scale-110 hover:bg-white"
      >
        <EyeOff className="h-4 w-4" aria-hidden="true" />
      </button>
    </motion.article>
  );
};