/**
 * Company logos for the cards. A logo is the company site's favicon, downloaded once at
 * export time and served from our own site, so a visitor's browser never contacts a third
 * party. The domain comes from the job URL when that is the employer's own site, otherwise
 * from a guess that is only accepted when the site's title names the company: a wrong
 * logo is worse than the letter badge the card falls back to.
 */

export interface LogoEntry {
  /** The company's site, or null when none could be verified. */
  domain: string | null;
  checked: string;
}
export type LogoIndex = Record<string, LogoEntry>;

/** Job-board hosts: the URL names the board, not the employer. */
const BOARD_HOSTS = [
  'ashbyhq.com', 'greenhouse.io', 'lever.co', 'smartrecruiters.com', 'myworkdayjobs.com', 'teamtailor.com',
  'recruitee.com', 'pinpointhq.com', 'bamboohr.com', 'workable.com', 'jobviewtrack.com', 'careerjet.com', 'jooble.org', 'successfactors.com', 'successfactors.eu', 'cloud.sap',
  // Multi-employer sites: a job's URL names the site, not the company.
  'europa.eu', 'remoteok.com', 'remotive.com', 'wellfound.com', 'workatastartup.com', 'ycombinator.com', 'werkenvoornederland.nl',
];
const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'ac', 'gov']);
const LEGAL_SUFFIX = /\b(inc|ltd|llc|gmbh|srl|spa|s\.?p\.?a|s\.?r\.?l|sa|bv|ag|plc|oy|ab|group|holding|holdings|technologies|technology)\b\.?/gi;
const RETRY_AFTER_MS = 14 * 86_400_000;

export function registrableDomain(host: string): string {
  const parts = host.toLowerCase().split('.');
  const keep = parts.length > 2 && SECOND_LEVEL.has(parts[parts.length - 2] ?? '') ? 3 : 2;
  return parts.slice(-keep).join('.');
}

export function employerDomain(url: string | null | undefined): string | null {
  let host: string;
  try {
    host = new URL(url ?? '').hostname;
  } catch {
    return null;
  }
  // No dot (localhost) or an IP address is not a company site.
  if (!host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':')) return null;
  const domain = registrableDomain(host);
  return BOARD_HOSTS.includes(domain) ? null : domain;
}

const alnum = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

export function domainCandidates(company: string): string[] {
  const slug = alnum(company.replace(LEGAL_SUFFIX, ' '));
  return slug.length < 3 ? [] : ['com', 'io', 'ai', 'co'].map((tld) => `${slug}.${tld}`);
}

/** Parked domains and error pages often repeat the name they were guessed from. */
const NOT_A_SITE = /for sale|parked|something went wrong|access denied|just a moment|not found|domain/i;

export function titleMatchesCompany(title: string, company: string): boolean {
  const name = alnum(company.replace(LEGAL_SUFFIX, ' '));
  if (name.length < 3 || NOT_A_SITE.test(title) || !alnum(title).includes(name)) return false;
  // A short name must be a whole word: "Ford" is not the end of "Stanford".
  return name.length >= 5 || new RegExp(`(^|[^a-z0-9])${name}([^a-z0-9]|$)`).test(title.toLowerCase());
}

/** A real PNG of sane size: an HTML error page saved as .png would be committed and served broken. */
export function isPng(bytes: Buffer): boolean {
  return bytes.length > 8 && bytes.length <= 1_000_000 && bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
}

/** What may become a file name and a URL: no path parts, no leading dot. */
const SAFE_DOMAIN = /^(?!.*\.\.)[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i;

/** The logo file a card should show, e.g. "gitlab.com.png", or null for the letter badge. */
export function logoFile(index: LogoIndex, company: string): string | null {
  const domain = index[company]?.domain;
  return domain ? `${domain}.png` : null;
}

export interface LogoDeps {
  /** The favicon bytes, or null when the domain has none. */
  fetchIcon(domain: string): Promise<Buffer | null>;
  /** The home page <title>, or null when the site does not answer. */
  fetchTitle(domain: string): Promise<string | null>;
  save(domain: string, png: Buffer): Promise<void>;
  /** Corrections kept in the repo: a company's real domain, or null for "no logo". Trusted without a title check. */
  overrides?: Record<string, string | null>;
  now?: Date;
  /** Epoch ms after which no new company is started; the rest are picked up on the next run. */
  deadline?: number;
}

/** Fill `index` for companies not yet resolved; a failed lookup is retried after two weeks. */
export async function resolveLogos(rows: Array<{ company: string; url?: string | null }>, index: LogoIndex, deps: LogoDeps): Promise<void> {
  const now = deps.now ?? new Date();
  // A company's best URL is one on its own site, if any of its rows has one.
  const urlOf = new Map<string, string | null | undefined>();
  for (const row of rows) if (!urlOf.has(row.company) || (!employerDomain(urlOf.get(row.company)) && employerDomain(row.url))) urlOf.set(row.company, row.url);
  for (const [company, url] of urlOf) {
    if (Date.now() >= (deps.deadline ?? Infinity)) break;
    const known = index[company];
    const recent = known !== undefined && now.getTime() - Date.parse(known.checked) < RETRY_AFTER_MS;
    const override = deps.overrides && Object.hasOwn(deps.overrides, company) ? deps.overrides[company] : undefined;
    if (override !== undefined) {
      if (known && (known.domain === override || (known.domain === null && recent))) continue;
    } else if (known && (known.domain || recent)) continue;
    const own = override ?? employerDomain(url);
    const candidates = (override === null ? [] : own ? [own] : domainCandidates(company)).filter((d) => SAFE_DOMAIN.test(d));
    let found: string | null = null;
    for (const domain of candidates) {
      // The employer's own URL is trusted; a guessed domain must name the company.
      if (!own && !titleMatchesCompany((await deps.fetchTitle(domain)) ?? '', company)) continue;
      const png = await deps.fetchIcon(domain);
      if (png) {
        await deps.save(domain, png);
        found = domain;
        break;
      }
    }
    index[company] = { domain: found, checked: now.toISOString() };
  }
}
