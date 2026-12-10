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
  /** True when the page named the board outright, false for a dataMap guess. */
  direct: boolean;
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
  // Labels are bounded to a DNS-valid length: an unbounded `+` here is quadratic
  // on a minified page (measured 46s on 9 MB with long alphanumeric runs).
  ['teamtailor', /([a-z0-9][a-z0-9-]{0,62})\.teamtailor\.com/gi],
  ['recruitee', /([a-z0-9][a-z0-9-]{0,62})\.recruitee\.com/gi],
  ['pinpoint', /([a-z0-9][a-z0-9-]{0,62})\.pinpointhq\.com/gi],
  ['bamboohr', /([a-z0-9][a-z0-9-]{0,62})\.bamboohr\.com/gi],
  ['personio', /([a-z0-9][a-z0-9-]{0,62})\.jobs\.personio\.(?:de|com)/gi],
  ['workable', /apply\.workable\.com\/([a-z0-9_-]{1,63})\//gi],
];

/** Values that look like a token but are URL furniture. */
const NOT_A_TOKEN = new Set([
  'embed', 'job', 'jobs', 'boards', 'www', 'api', 'assets', 'static',
  'en', 'careers', 'home', 'apply', 'app',
  'cdn', 'dashboard', 'help', 'support', 'status', 'blog', 'go', 'link', 'assets',
  'resources', 'developers', 'login', 'marketplace', 'documentation', 'trust', 'community',
]);

/**
 * Keys of a Next.js/embedded `dataMap`, which is how Vinted names its boards.
 * Only the first key of each occurrence is read: those payloads hold one board
 * per map (`vintedde` and `vinteden` are separate maps on that page).
 */
const DATA_MAP = /"dataMap"\s*:\s*\{\s*"([a-z0-9_-]+)"\s*:/gi;

/** Workday exposes its whole identity in the host: `<tenant>.<shard>.myworkdayjobs.com/<site>`. */
const WORKDAY = /([a-z0-9][a-z0-9-]{0,62})\.(wd\d+)\.myworkdayjobs\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?([a-z0-9_-]{1,63})/gi;

export function fingerprintCareersPage(html: string): BoardCandidate[] {
  const found: BoardCandidate[] = [];
  const seen = new Set<string>();
  const push = (ats: string, token: string, evidence: string, direct = true): void => {
    const key = `${ats}:${token.toLowerCase()}`;
    if (!token || NOT_A_TOKEN.has(token.toLowerCase()) || seen.has(key)) return;
    seen.add(key);
    found.push({ ats, token, evidence, direct });
  };

  for (const match of html.matchAll(WORKDAY)) {
    // A CXS path (`/wday/cxs/<tenant>/<site>/jobs`) puts the API route where a
    // site id normally sits; taking it produced `abbott|wd5|wday`.
    if (/^(wday|cxs)$/i.test(match[3])) continue;
    push('workday', `${match[1]}|${match[2]}|${match[3]}`, 'myworkdayjobs host');
  }
  for (const [ats, pattern] of URL_PATTERNS) {
    for (const match of html.matchAll(pattern)) push(ats, match[1], `${ats} board URL`);
  }
  for (const match of html.matchAll(DATA_MAP)) push('greenhouse', match[1], 'embedded dataMap key', false);

  return found;
}


/**
 * The board behind a page that renders its listings with JavaScript: watch the
 * network instead of the DOM. Such a page has to *call* its ATS, so the request
 * URLs name the board even when the HTML never does.
 *
 * Measured on careers.adyen.com (static HTML: nothing; network: `greenhouse:adyen`)
 * and jobs.elastic.co (no ATS host requested at all — the technique is not
 * universal, which is why the caller verifies before trusting).
 */
const NETWORK_PATTERNS: Array<[ats: string, pattern: RegExp]> = [
  ['greenhouse', /boards-api\.greenhouse\.io\/v1\/boards\/([a-z0-9_-]+)/i],
  ['greenhouse', /(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/embed\/job_(?:board|app)\?[^"'\s]*?\bfor=([a-z0-9_-]+)/i],
  ['lever', /api\.lever\.co\/v0\/postings\/([a-z0-9_-]+)/i],
  ['ashby', /api\.ashbyhq\.com\/posting-api\/job-board\/([a-z0-9_-]+)/i],
  ['smartrecruiters', /api\.smartrecruiters\.com\/v1\/companies\/([A-Za-z0-9]+)/],
  ['workable', /apply\.workable\.com\/([a-z0-9_-]{1,63})\//i],
];

/** Workday puts the whole identity in the CXS request path. */
const NETWORK_WORKDAY = /([a-z0-9][a-z0-9-]{0,62})\.(wd\d+)\.myworkdayjobs\.com\/wday\/cxs\/[a-z0-9-]+\/([a-z0-9_-]{1,63})/i;

export function boardsFromRequestUrls(urls: readonly string[]): BoardCandidate[] {
  const found: BoardCandidate[] = [];
  const seen = new Set<string>();
  const push = (ats: string, token: string, evidence: string): void => {
    const key = `${ats}:${token.toLowerCase()}`;
    if (!token || NOT_A_TOKEN.has(token.toLowerCase()) || seen.has(key)) return;
    seen.add(key);
    // A request the page itself made is evidence, not a guess.
    found.push({ ats, token, evidence, direct: true });
  };

  for (const url of urls) {
    const workday = NETWORK_WORKDAY.exec(url);
    if (workday) push('workday', `${workday[1]}|${workday[2]}|${workday[3]}`, 'workday CXS request');
    for (const [ats, pattern] of NETWORK_PATTERNS) {
      const match = url.match(pattern);
      if (match) push(ats, match[1], `${ats} API request`);
    }
    // Host-shaped boards: the token is the leftmost label of the board host, so
    // `cdn.teamtailor.com` is infrastructure and must not become `teamtailor:cdn`.
    let host = '';
    try {
      host = new URL(url).hostname.toLowerCase();
    } catch {
      continue;
    }
    for (const [ats, suffix] of [['teamtailor', '.teamtailor.com'], ['recruitee', '.recruitee.com'], ['pinpoint', '.pinpointhq.com'], ['bamboohr', '.bamboohr.com']] as const) {
      if (!host.endsWith(suffix)) continue;
      const label = host.slice(0, -suffix.length);
      if (label && !label.includes('.')) {
        // A host label can also be an embed partner; only an API call is proof.
        const key = `${ats}:${label}`;
        if (!NOT_A_TOKEN.has(label) && !seen.has(key)) {
          seen.add(key);
          found.push({ ats, token: label, evidence: `${ats} board host`, direct: false });
        }
      }
    }
  }
  return found;
}
