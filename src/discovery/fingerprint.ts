/**
 * Careers-page fingerprinting: given the HTML of a company's own careers page,
 * name the job board behind it.
 *
 * This is how Vinted was found. `careers.vinted.com` is a Next.js front end that
 * never links to Greenhouse, but its embedded payload contains
 * `"dataMap":{"vinteden":{"jobs":[...]` — the board tokens, disguised as locales.
 * The same page's posting URLs carry `?gh_jid=`, which is Greenhouse's job id.
 *
 * Candidates are *unverified*: a caller must ask the board API before trusting
 * one, because the pattern is generic JSON and can name anything.
 */

export interface BoardCandidate {
  ats: string;
  token: string;
  /** Where in the page this came from, so a human can check it. */
  evidence: string;
}

/** Explicit board URLs — the reliable half: the page (or its script) says so. */
const URL_PATTERNS: Array<[ats: string, pattern: RegExp]> = [
  // Greenhouse embed: boards.greenhouse.io/embed/job_app?for=<token>&token=...
  ['greenhouse', /(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/embed\/job_(?:board|app)\?[^"'\s<>]*?\bfor=([a-z0-9_-]+)/gi],
  // Greenhouse board: job-boards.greenhouse.io/<token>/jobs/<id>
  ['greenhouse', /(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/([a-z0-9_-]+)\//gi],
  ['lever', /jobs\.lever\.co\/([a-z0-9_-]+)/gi],
  ['ashby', /jobs\.ashbyhq\.com\/([a-z0-9_-]+)/gi],
  ['smartrecruiters', /jobs\.smartrecruiters\.com\/([A-Za-z0-9]+)\//g],
  ['teamtailor', /([a-z0-9-]+)\.teamtailor\.com/gi],
  ['recruitee', /([a-z0-9-]+)\.recruitee\.com/gi],
  ['workable', /apply\.workable\.com\/([a-z0-9_-]+)\//gi],
  ['personio', /([a-z0-9-]+)\.jobs\.personio\.(?:de|com)/gi],
];

/** Values that look like a token but are URL furniture. */
const NOT_A_TOKEN = new Set(['embed', 'job', 'jobs', 'boards', 'www', 'api', 'assets', 'static']);

/**
 * Keys of a Next.js/embedded `dataMap`, which is how Vinted names its boards.
 * Only the first key of each occurrence is read: those payloads hold one board
 * per map (`vintedde` and `vinteden` are separate maps on that page).
 */
const DATA_MAP = /"dataMap"\s*:\s*\{\s*"([a-z0-9_-]+)"\s*:/gi;

/** Workday exposes its whole identity in the host: `<tenant>.<shard>.myworkdayjobs.com/<site>`. */
const WORKDAY = /([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?([a-z0-9_-]+)/gi;

export function fingerprintCareersPage(html: string): BoardCandidate[] {
  const found: BoardCandidate[] = [];
  const seen = new Set<string>();
  const push = (ats: string, token: string, evidence: string): void => {
    const key = `${ats}:${token.toLowerCase()}`;
    if (!token || NOT_A_TOKEN.has(token.toLowerCase()) || seen.has(key)) return;
    seen.add(key);
    found.push({ ats, token, evidence });
  };

  for (const match of html.matchAll(WORKDAY)) {
    push('workday', `${match[1]}|${match[2]}|${match[3]}`, 'myworkdayjobs host');
  }
  for (const [ats, pattern] of URL_PATTERNS) {
    for (const match of html.matchAll(pattern)) push(ats, match[1], `${ats} board URL`);
  }
  for (const match of html.matchAll(DATA_MAP)) push('greenhouse', match[1], 'embedded dataMap key');

  return found;
}

/** What a fingerprint is worth before verification: a guess, ranked by how it was found. */
export function isDirectEvidence(candidate: BoardCandidate): boolean {
  return candidate.evidence !== 'embedded dataMap key';
}
