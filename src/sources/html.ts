/** Shared HTML-to-text helper for job descriptions from all sources. */
const NAMED: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", euro: '€', pound: '£', dollar: '$' };

/** Decode HTML entities once, in a single pass (numeric, hex and the common named ones). Non-breaking spaces become plain spaces. */
export function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (whole, dec?: string, hex?: string, name?: string) => {
    if (name) return Object.hasOwn(NAMED, name.toLowerCase()) ? NAMED[name.toLowerCase()]! : whole;
    const code = dec ? Number(dec) : Number.parseInt(hex ?? '', 16);
    // Keep NUL, other control characters (tab/newline/CR are fine) and lone surrogates out of stored text.
    if (code > 0x10ffff || (code < 0x20 && ![9, 10, 13].includes(code)) || (code >= 0xd800 && code <= 0xdfff)) return whole;
    return code === 0xa0 ? ' ' : String.fromCodePoint(code);
  });
}

export function stripHtml(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/**
 * Convert raw HTML into readable plain text while preserving paragraphs,
 * line breaks and list structure. Unlike stripHtml this does not collapse
 * everything to a single space, so multi-paragraph descriptions stay legible.
 */
export function htmlToPlainText(html: string): string {
  return (
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|ul|ol|h[1-6]|blockquote|tr)>/gi, '\n')
      .replace(/<li[^>]*>/gi, '\n• ')
      .replace(/<\/li>/gi, '')
      .replace(/<h([1-6])[^>]*>/gi, '\n\n### ')
      .replace(/<[^>]*>/g, '')
      // Trim each line and collapse runs of blank lines
      .split('\n')
      .map((line) => decodeEntities(line).replace(/\s+/g, ' ').trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

/** Fetch a URL with a hard timeout so a hung request can't wedge a scan. */
export async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 20000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** A Retry-After header (seconds, or an HTTP date) as milliseconds, capped. Null when absent, unreadable, zero or past: no usable hint. */
export function retryAfterMs(value: string | null | undefined, capMs = 15_000, now = Date.now()): number | null {
  const v = (value ?? '').trim();
  const ms = /^\d+$/.test(v) ? Number(v) * 1000 : /[a-z]/i.test(v) ? Date.parse(v) - now : Number.NaN;
  return ms > 0 ? Math.min(ms, capMs) : null;
}

/**
 * How long one scan may spend in total waiting out HTTP 429. Once it is spent, a throttled server is not waited on
 * again (a circuit breaker), so a hard throttle costs minutes, never the whole job. `scanCompanies` resets it.
 */
const DEFAULT_THROTTLE_BUDGET_MS = 180_000;
let throttleBudgetMs = DEFAULT_THROTTLE_BUDGET_MS;
export const setThrottleBudget = (ms = DEFAULT_THROTTLE_BUDGET_MS): void => { throttleBudgetMs = ms; };

/** Wait `ms` out of the scan's 429 budget; false (without waiting) when the budget cannot cover it. */
export async function waitOut429(ms: number, sleep: (ms: number) => Promise<unknown> = (n) => new Promise((r) => setTimeout(r, n))): Promise<boolean> {
  if (throttleBudgetMs <= 0 || ms > throttleBudgetMs) return false;
  throttleBudgetMs -= ms;
  await sleep(ms);
  return true;
}

/**
 * fetchWithTimeout that waits out a 429 (the server's Retry-After, else 1 s then 3 s) and asks again, at most twice
 * more and only while the scan's 429 budget lasts; any other answer, and a 429 that persists, is handed back for the
 * caller to judge. `gate` runs before every attempt, the retries included, so a caller that spaces its requests
 * spaces the retried ones too.
 */
export async function fetchPatient(
  url: string,
  init: RequestInit = {},
  timeoutMs = 20000,
  sleep?: (ms: number) => Promise<unknown>,
  gate?: () => Promise<void>,
): Promise<Response> {
  await gate?.();
  let res = await fetchWithTimeout(url, init, timeoutMs);
  for (let retry = 0; retry < 2 && res.status === 429; retry += 1) {
    await res.body?.cancel().catch(() => undefined);
    if (!(await waitOut429(retryAfterMs(res.headers.get('Retry-After')) ?? 1000 * 3 ** retry, sleep))) return res;
    await gate?.();
    res = await fetchWithTimeout(url, init, timeoutMs);
  }
  return res;
}

/** A host answered 429 with a wait too long to sit through: the caller should stop asking that kind until `untilMs`. */
export class RateLimited extends Error {
  constructor(
    readonly kind: string,
    readonly untilMs: number,
  ) {
    super(`${kind}: HTTP 429 (rate limited until ${new Date(untilMs).toISOString()})`);
  }
}

/** Build a RateLimited from a 429 response: the full Retry-After, half an hour when absent, at most six hours. */
export function rateLimitedFrom(kind: string, res: Response, now = Date.now()): RateLimited {
  const wait = retryAfterMs(res.headers.get('Retry-After'), 6 * 3_600_000, now) ?? 30 * 60_000;
  return new RateLimited(kind, now + wait);
}
