import { stripHtml } from './sources/html.js';
/**
 * Market focus: Italy, Spain, Netherlands only, with a hard freshness cutoff.
 * Centralized here so scan-time filtering and DB purging use the exact same
 * rules — one place to widen the market or loosen the cutoff later.
 */

/** Countries jobhopper currently targets. */
export const TARGET_COUNTRIES = ['Italy', 'Spain', 'Netherlands'] as const;
export type TargetCountry = (typeof TARGET_COUNTRIES)[number];

/**
 * City/region spellings that boards actually use. The scan gate and the DB
 * country filter both read this list, so "Milano" counts as Italy everywhere.
 */
const COUNTRY_ALIASES: Record<TargetCountry, string[]> = {
  Italy: [
    'italia', 'italy', 'italian republic', 'republic of italy', 'repubblica italiana',
    'milano', 'milan', 'roma', 'rome', 'torino', 'turin', 'napoli', 'naples', 'bologna',
    'firenze', 'florence', 'genova', 'genoa', 'venezia', 'venice', 'verona', 'padova', 'padua',
    'bari', 'palermo', 'catania', 'messina', 'cagliari', 'sassari', 'perugia', 'ancona',
    'pescara', 'pesaro', 'urbino', 'lecce', 'taranto', 'reggio calabria', 'reggio emilia', 'modena', 'parma',
    'piacenza', 'brescia', 'bergamo', 'monza', 'varese', 'novara', 'udine', 'trieste',
    'trento', 'bolzano', 'trentino', 'alto adige', 'lombardia', 'piemonte', 'veneto',
    'toscana', 'lazio', 'campania', 'puglia', 'sicilia', 'sardegna', 'liguria', 'friuli',
    'umbria', 'abruzzo', 'molise', 'basilicata', 'calabria', 'emilia romagna',
    'emilia-romagna',
  ],
  Spain: ['españa', 'espana', 'madrid', 'barcelona', 'valencia', 'sevilla', 'seville', 'bilbao', 'malaga'],
  Netherlands: ['nederland', 'amsterdam', 'rotterdam', 'utrecht', 'den haag', 'the hague', 'eindhoven', 'groningen'],
};

/**
 * Ingest floor: postings older than this are not stored at all. This is not the
 * freshness window — a live role stays posted for weeks, so age is a ranking
 * input, not a reason to delete (see NEXT_STEPS.md, 2026-11-13).
 */
export const MAX_JOB_AGE_DAYS = 30;
/**
 * How long an *unjudged* row survives without its board returning it. Judged and
 * applied rows are history and are never purged for age.
 */
export const UNSEEN_RETENTION_DAYS = 7;
/**
 * Sources whose adapter can only ever read the first screen (measured 2026-12-02:
 * YC serves the same 34 postings on every page, Wellfound the latest 49). Their
 * silence is not evidence of delisting, so they are never purged as `unseen`.
 */
export const PARTIAL_SOURCES = new Set(['ycombinator', 'wellfound']);

/**
 * Third-party boards: they repeat postings that live on an employer's own hiring
 * system, so they are leads for finding that board, never shown or judged.
 */
export const LEAD_SOURCES = new Set(['ycombinator', 'wellfound', 'eures']);
export function isLeadSource(source: string | null | undefined): boolean {
  return !!source && (source.startsWith('aggregator-') || LEAD_SOURCES.has(source));
}

/** Below this many characters of posting text there is nothing to judge fit on. */
const THIN_DESCRIPTION_CHARS = 300;
export function isThinDescription(description: string | null | undefined): boolean {
  // The adapters' "Salary: ..." line is not posting text.
  // Greenhouse stores HTML: count the words, not the tags.
  return stripHtml((description ?? '').replace(/^Salary:[^\n]*\n+/, '')).trim().length < THIN_DESCRIPTION_CHARS;
}

/** Only direct postings with enough text are worth a judge call. */
export function isJudgeable(row: { source?: string | null; description?: string | null }): boolean {
  return !isLeadSource(row.source) && !isThinDescription(row.description);
}

/** A posting older than this is not worth a judge call: it is probably gone, filled or ignored by the time you act. */
export const JUDGE_MAX_AGE_DAYS = 14;

/**
 * True when a posting is young enough to judge. Its own date counts; an undated or unparsable one counts from when
 * we first saw it; one we know nothing about was just ingested. Only first-time judging uses this: a verdict already
 * paid for stays, and an explicit re-judge is the caller's choice.
 */
export function isJudgeFresh(
  row: { posted_at?: string | null; postedAt?: string | null; first_seen?: string | null },
  now: Date = new Date(),
): boolean {
  const stamp = [row.posted_at ?? row.postedAt, row.first_seen].map((v) => Date.parse(v ?? '')).find((t) => !Number.isNaN(t));
  return stamp === undefined || now.getTime() - stamp <= JUDGE_MAX_AGE_DAYS * 86_400_000;
}

/** A board that lists everything every scan (every 3 hours) has dropped a row it has not returned for this long; 3 days rides out a missed run. */
export const DELISTED_AFTER_DAYS = 3;

/**
 * True when a snapshot row's posting is gone from its board. Workday caps its own
 * listing and partial sources never see a whole board, so silence proves nothing
 * there. A row with no usable last_seen falls back to the 30-day ingest floor.
 */
export function isDelisted(
  row: { source?: string | null; last_seen?: string | null; posted_at?: string | null },
  now: Date = new Date(),
): boolean {
  const source = row.source ?? '';
  if (!source) return false; // no evidence either way
  if (source === 'workday' || PARTIAL_SOURCES.has(source)) return false;
  // An unparsable last_seen compares false: unknown, kept.
  if (row.last_seen) return Date.parse(row.last_seen) < now.getTime() - DELISTED_AFTER_DAYS * 86_400_000;
  if (UNDATED_SOURCES.has(source) && !row.posted_at) return false;
  return !isFresh(row.posted_at, now);
}
/** EURES' own request window (the EU feed republishes old vacancies in bulk). */
export const TARGET_MARKET_MAX_AGE_DAYS = 3;

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const wholeWord = (term: string) => new RegExp(`(^|[^\\p{L}])${escapeRegExp(term)}($|[^\\p{L}])`, 'u');

/** Precompiled per country: the English name plus every alias. */
const COUNTRY_MATCHERS: Record<TargetCountry, RegExp[]> = Object.fromEntries(
  TARGET_COUNTRIES.map((country) => [
    country,
    [country, ...COUNTRY_ALIASES[country]].map((term) => wholeWord(term.toLowerCase())),
  ]),
) as Record<TargetCountry, RegExp[]>;

/** True when `country` names one of the target markets (case-insensitive). */
export function isTargetCountry(country: string | null | undefined): country is TargetCountry {
  if (!country) return false;
  const lower = country.trim().toLowerCase();
  return TARGET_COUNTRIES.some((c) => c.toLowerCase() === lower);
}

/**
 * ISO codes in a country-code position. Feeds write "Amersfoort, NL, 3818 LN"
 * far more often than "Netherlands", and a bare whole-word match on "it"/"nl"
 * would fire on English prose — "IT Support, London" and "Customer Support (IT)"
 * both did when this was first written. So the code must sit after a comma,
 * semicolon or space, and be followed by punctuation, the end of the string, or
 * a postcode.
 */
const COUNTRY_CODES: Record<TargetCountry, RegExp> = {
  Italy: /(?:^|[,;(/\s]\s*)it(?=\s*[,;]\s*\d|\s*$|\s+\d{4,5})/i,
  Spain: /(?:^|[,;(/\s]\s*)es(?=\s*[,;]\s*\d|\s*$|\s+\d{4,5})/i,
  Netherlands: /(?:^|[,;(/\s]\s*)nl(?=\s*[,;]\s*\d|\s*$|\s+\d{4,5})/i,
};

/**
 * True if `location` is in `country`, matching its city/region aliases with
 * whole words ("Manufacturing" is not Turin, "Bolognaise" is not Bologna) or an
 * ISO country code in country position.
 */
export function matchesCountry(location: string | null | undefined, country: string): boolean {
  if (!location || !country) return false;
  const lower = location.toLowerCase();
  const target = TARGET_COUNTRIES.find((c) => c.toLowerCase() === country.trim().toLowerCase());
  if (target && COUNTRY_CODES[target].test(lower)) return true;
  const matchers = target ? COUNTRY_MATCHERS[target] : [wholeWord(country.trim().toLowerCase())];
  return matchers.some((re) => re.test(lower));
}

/**
 * Sources whose feeds carry no posting date at all. Kept here because the purge
 * runs without a source adapter in hand; the scan gate reads the same set.
 */
export const UNDATED_SOURCES: ReadonlySet<string> = new Set(['successfactors', 'pinpoint', 'factorial']);

/** The first target country a location names, or null. */
export function targetCountryOf(location: string | null | undefined): TargetCountry | null {
  return TARGET_COUNTRIES.find((country) => matchesCountry(location, country)) ?? null;
}

/** True if `location` mentions at least one target country. */
export function isTargetMarket(location: string | null | undefined): boolean {
  return targetCountryOf(location) !== null;
}

/**
 * A remote role is doable from Italy when its employer sits anywhere in the
 * EU/EEA (plus the UK and Switzerland, which are one timezone away and hire
 * across borders routinely). These are *not* added to TARGET_COUNTRIES: nobody
 * commutes to Warsaw, so they only count when the posting says remote.
 */
const REMOTE_EU_TERMS = [
  // EU + EEA names, as boards write them.
  'austria', 'belgium', 'bulgaria', 'croatia', 'cyprus', 'czech republic', 'czechia',
  'denmark', 'estonia', 'finland', 'france', 'germany', 'greece', 'hungary', 'iceland',
  'ireland', 'italy', 'latvia', 'liechtenstein', 'lithuania', 'luxembourg', 'malta',
  'netherlands', 'norway', 'poland', 'portugal', 'romania', 'slovakia', 'slovenia',
  'spain', 'sweden', 'switzerland', 'united kingdom', 'great britain',
  // Region-wide wording: "Remote - Europe", "EMEA, remote".
  'europe', 'emea',
  // Hubs that appear without their country ("Berlin (Remote)", "Remote - Warsaw").
  'amsterdam', 'athens', 'barcelona', 'berlin', 'bratislava', 'brno', 'brussels',
  'bucharest', 'budapest', 'copenhagen', 'dublin', 'düsseldorf', 'frankfurt', 'geneva',
  'hamburg', 'helsinki', 'krakow', 'kraków', 'lisbon', 'lisboa', 'ljubljana', 'london',
  'luxembourg city', 'lyon', 'madrid', 'milan', 'milano', 'munich', 'münchen', 'nicosia',
  'oslo', 'paris', 'porto', 'prague', 'praha', 'riga', 'rome', 'roma', 'sofia',
  'stockholm', 'tallinn', 'valletta', 'vienna', 'vilnius', 'warsaw', 'warszawa',
  'wroclaw', 'wrocław', 'zagreb', 'zurich', 'zürich',
];

const REMOTE_EU_MATCHERS = REMOTE_EU_TERMS.map((term) => wholeWord(term));

/**
 * US geography, for remote roles only. The candidate is in the EU but will take a
 * US employer's remote job when EU citizens are eligible, which the judge decides
 * from the description — this gate only has to stop *on-site* US rows, which it
 * does by requiring REMOTE_MARKER.
 *
 * Only an explicit US token counts. A `, CA`-style state suffix was tried and
 * removed: `CA` is Canada, `IL` Israel, `ID` Indonesia, `CO` Colombia — the table
 * was an ISO-code collision list (docs/COVERAGE.md).
 */
const REMOTE_US_TERMS = ['united states', 'united states of america', 'usa', 'u.s.', 'u.s.a.'];
const REMOTE_US_MATCHERS = REMOTE_US_TERMS.map((term) => wholeWord(term));
/** An uppercase `US` token: "Remote (US)", "US Remote", "New York, US". */
const US_TOKEN = /(?:^|[^\p{L}])US(?:$|[^\p{L}])/u;

/** True when the text places the role in the US, in a form a feed actually uses. */
export function mentionsUs(text: string): boolean {
  return US_TOKEN.test(text) || REMOTE_US_MATCHERS.some((re) => re.test(text.toLowerCase()));
}

/** "remote", "work from home", "home based" (Canonical), "anywhere", "distributed" — how boards say remote. */
const REMOTE_MARKER = /\b(remote|work from home|wfh|home ?office|home[- ]based|telecommut\w*|anywhere|distributed)\b/i;

/** A location that names only a region ("EMEA", "Europe / EMEA", "EU"): no office is there, so the role is remote by nature. It must end on a region. */
const REGION = '(?:europe|emea|eu|eea|european union|european economic area)';
const REGION_ONLY = new RegExp(`^(?:${REGION}\\s*(?:[,/&-]|and|or)\\s*)*${REGION}$`, 'i');

/**
 * A remote marker the title states as a work arrangement: "(Remote)", "(100% Remote, EU)", "- Remote", "fully remote".
 * Not a bare word, which is also a product name ("Remote Sensing Engineer"), and not a negation or a mix ("Non-Remote", "Hybrid/Remote").
 * The title never supplies the geography.
 */
const TITLE_REMOTE = /\(\s*(?:100%\s*|fully\s+)?remote\s*(?:[,/|-]\s*[\p{L} ]{1,20})?\)|[-–—|,]\s*(?:100%\s*)?remote\s*$|(?<!\b(?:not|non|no)[\s-])(?:\b100%|\bfully)\s+remote\b/iu;

/**
 * True when a posting is remote AND based somewhere the candidate can work from:
 * anywhere in the EU/EEA (REMOTE_EU_TERMS), or the US — where EU-eligibility is
 * the judge's call, not the gate's. A bare "Remote" with no geography is still
 * not enough: it is as likely to mean India-only.
 */
export function isRemoteEligible(
  location: string | null | undefined,
  workplaceType?: string | null,
  title?: string | null,
): boolean {
  const text = `${location ?? ''} ${workplaceType ?? ''}`;
  // The board's own on-site or hybrid label beats anything a region or a title implies.
  const inOffice = /\b(?:on-?site|hybrid|in-?office)\b/i.test(workplaceType ?? '');
  if (!inOffice && REGION_ONLY.test((location ?? '').trim())) return true;
  if (!REMOTE_MARKER.test(text) && (inOffice || !TITLE_REMOTE.test(title ?? ''))) return false;
  const lower = text.toLowerCase();
  return REMOTE_EU_MATCHERS.some((re) => re.test(lower)) || mentionsUs(text);
}

/**
 * The scan/purge boundary: on-site in a target country, or remote for an EU
 * employer. Everything else is not something the candidate can say yes to.
 */
export function isMarketEligible(
  location: string | null | undefined,
  workplaceType?: string | null,
  title?: string | null,
): boolean {
  return isTargetMarket(location) || isRemoteEligible(location, workplaceType, title);
}


/**
 * True if `postedAt` is parseable and newer than the ingest floor
 * (MAX_JOB_AGE_DAYS). A missing or unparsable date is treated as stale — we'd
 * rather drop an ambiguous posting than keep a possibly-ancient one.
 */
export function isFresh(
  postedAt: string | null | undefined,
  now: Date = new Date(),
  maxAgeDays = MAX_JOB_AGE_DAYS,
): boolean {
  if (!postedAt) return false;
  const posted = new Date(postedAt);
  if (Number.isNaN(posted.getTime())) return false;
  const ageMs = now.getTime() - posted.getTime();
  return ageMs <= maxAgeDays * 24 * 60 * 60 * 1000;
}

export interface RetentionState {
  location?: string | null;
  /** The board's own workplace label, when it had one. */
  workplaceType?: string | null;
  /** True when the source has no posting dates at all (see UNDATED_SOURCES). */
  undated?: boolean;
  title?: string | null;
  appliedAt?: string | null;
  postedAt?: string | null;
  /** When a board last returned this row; null means unknown (pre-last_seen rows). */
  lastSeen?: string | null;
  /**
   * True when the row's board stopped at its own budget instead of reaching the
   * end of its listing. Then "not returned" and "old date" are both facts about
   * the adapter, not about the posting, and neither may delete it.
   */
  capped?: boolean;
  /** The row's source, for sources that never see their whole board. */
  source?: string | null;
  judged: boolean;
}

/**
 * Why a stored row should be deleted, or null to keep it. One rule set, shared
 * by the cleanup command and its tests:
 *  - judged or applied rows are history, always kept;
 *  - otherwise off-market/off-role junk goes;
 *  - a row whose board stopped short is kept: the adapter's budget is the reason
 *    it was not re-fetched, not the board delisting it;
 *  - otherwise a row its board has stopped returning for UNSEEN_RETENTION_DAYS goes;
 *  - otherwise a row older than the ingest floor goes.
 */
export function purgeReason(
  row: RetentionState,
  now: Date = new Date(),
): 'off-market' | 'unseen' | 'stale' | null {
  if (
    !row.appliedAt &&
    (!isMarketEligible(row.location, row.workplaceType, row.title) || !isRelevantRole(row.title))
  ) {
    return 'off-market';
  }
  if (row.judged || row.appliedAt) return null;
  // The board never enumerated itself, so silence and age are not evidence.
  if (row.capped) return null;
  // A first-screen-only source never saw the row's neighbours either.
  if (row.source && PARTIAL_SOURCES.has(row.source)) return null;
  // Workday boards are read whole only about daily, and not at all while rate limited: silence proves nothing (as in isDelisted).
  if (row.lastSeen && row.source !== 'workday') {
    const seen = new Date(row.lastSeen);
    // An unparsable last_seen is unknown, not old: keep and let the posted_at
    // floor decide.
    if (!Number.isNaN(seen.getTime()) && now.getTime() - seen.getTime() > UNSEEN_RETENTION_DAYS * 86_400_000) {
      return 'unseen';
    }
  }
  // A source with no dates at all keeps the row: liveness was its only clock,
  // and it just passed. A dateless row from any OTHER source is still stale.
  if (row.undated && !row.postedAt) return null;
  return isFresh(row.postedAt, now) ? null : 'stale';
}

/**
 * Software-engineering titles only. Bare "engineer"/"developer" used to let in
 * sales, consulting, mechanical and fashion roles. Matching is word-boundary
 * based: "ios" must not hit "sanitari-os" and "dj" must not hit "a-dj-unto".
 * The judge is still the quality gate; this only decides what is worth a call.
 */
const ENGINEERING_KEYWORDS = [
  'software', 'frontend', 'front-end', 'backend', 'back-end', 'full-stack', 'fullstack', 'full stack',
  'devops', 'sre', 'site reliability', 'platform engineer', 'infrastructure engineer',
  'data engineer', 'ml engineer', 'machine learning', 'qa', 'sdet', 'test automation', 'test engineer',
  'security engineer', 'cybersecurity', 'systems engineer', 'cloud engineer', 'mobile', 'ios', 'android',
  'embedded', 'firmware', 'ai engineer', 'forward deployed',
  // Italian titles. The gate used to be English-only, so these never reached the
  // judge. Broad on purpose: the judge is the quality gate.
  'sviluppo software', 'ingegnere informatico',
];
/** Stems: the word continues after the stem (sviluppatore, desarrolladora…). */
const ENGINEERING_STEMS = ['sviluppator', 'programmator', 'desarrollador', 'ontwikkelaar', 'programmeur'];
/** Music-industry production roles; "music" alone matched marketing/creator jobs. */
const MUSIC_KEYWORDS = [
  'music producer', 'music licensing', 'music supervisor', 'sound design', 'sound engineer',
  'audio engineer', 'a&r', 'composer', 'mastering', 'mixing engineer', 'dj', 'producer',
];
/** Language-named roles ("Java Developer"); bare "developer" stays out, so sales and business roles do not pass. */
const LANGUAGE_ROLE = /\b(java|javascript|typescript|python|node(\.?js)?|go(lang)?|php|ruby|rust|react(\.?js)?|kotlin|scala|angular|vue(\.?js)?|next\.?js|c#)\s+(developer|engineer)\b(?!\s+(advocate|recruiter|relations))|\bproduct engineer\b|\breliability engineer\b|devop's/i;
/** "Product Engineer" and "Reliability Engineer" also name plant and hardware jobs. */
const NON_SOFTWARE_TITLE = /\b(mechanical|manufacturing|maintenance|hvac|process|quality|civil|electrical|chemical|industrial)\b/i;
/** The profile excludes junior/intern roles; drop them before the judge. */
const EXCLUDED_TITLE = /\b(intern|internship|tirocinio|stage|junior|graduate|apprentice)\b/i;

const wordMatcher = (term: string) => new RegExp(`(^|[^\\p{L}])${escapeRegExp(term)}($|[^\\p{L}])`, 'u');
const stemMatcher = (stem: string) => new RegExp(`(^|[^\\p{L}])${escapeRegExp(stem)}`, 'u');
const KEYWORD_MATCHERS = [...ENGINEERING_KEYWORDS, ...MUSIC_KEYWORDS].map(wordMatcher);
const STEM_MATCHERS = ENGINEERING_STEMS.map(stemMatcher);

/**
 * Title families the SuccessFactors boards (local employer offices, mostly hybrid) filled with rows the judge
 * never rated strong or fair: devops 0 of 49, security 0 of 33, qa/test 0 of 33, embedded 0 of 8, Dutch-language
 * 'ontwikkelaar' 0 of 13 (measured 2026-12-10 with `board-roi`). Matched on the role head, so 'Backend Engineer, Security
 * Platform' or 'Software Engineer (Test-Driven)' still pass. Applied to that source only, before the judge is paid.
 */
const LOW_YIELD_TITLE = /\b(devsecops|devops|(cyber)?security (engineer|architect|analyst|specialist)|(qa|test(ing)?)( \w+)? (engineer|analyst|lead)|tester|embedded (software|systems?) engineer)\b|ontwikkelaar/i;
export function isLowYieldTitle(title: string | null | undefined): boolean {
  return !!title && LOW_YIELD_TITLE.test(title);
}

/** True when title is a software-engineering or music-production role. */
export function isRelevantRole(title: string | null | undefined): boolean {
  if (!title) return false;
  if (EXCLUDED_TITLE.test(title)) return false;
  const lower = title.toLowerCase();
  return (
    KEYWORD_MATCHERS.some((re) => re.test(lower)) ||
    STEM_MATCHERS.some((re) => re.test(lower)) ||
    (LANGUAGE_ROLE.test(lower) && !NON_SOFTWARE_TITLE.test(lower))
  );
}

/**
 * The full scan-time quality gate in one predicate: eligible market, above the
 * ingest floor, relevant role. scan.ts and adapters share this so the gate
 * can't drift between call sites.
 */
export function passesMarketGate(job: {
  location?: string | null;
  workplaceType?: string | null;
  postedAt?: string | null;
  title?: string | null;
}): boolean {
  return (
    isMarketEligible(job.location, job.workplaceType, job.title) && isFresh(job.postedAt) && isRelevantRole(job.title)
  );
}
