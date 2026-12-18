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
/** A Retry-After header (seconds, or an HTTP date) as milliseconds, capped; null when absent or unreadable. */
export function retryAfterMs(value: string | null | undefined, capMs = 15_000, now = Date.now()): number | null {
  const v = (value ?? '').trim();
  const ms = /^\d+$/.test(v) ? Number(v) * 1000 : /[a-z]/i.test(v) ? Date.parse(v) - now : Number.NaN;
  return Number.isFinite(ms) ? Math.min(Math.max(ms, 0), capMs) : null;
}

/**
 * fetchWithTimeout that waits out a 429 (the server's Retry-After, else 1 s then 3 s) and asks again, at most
 * twice more; any other answer, and a 429 that persists, is handed back for the caller to judge.
 */
export async function fetchPatient(url: string, init: RequestInit = {}, timeoutMs = 20000): Promise<Response> {
  let res = await fetchWithTimeout(url, init, timeoutMs);
  for (let retry = 0; retry < 2 && res.status === 429; retry += 1) {
    const wait = retryAfterMs(res.headers.get('Retry-After')) ?? 1000 * 3 ** retry;
    await res.body?.cancel().catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, wait));
    res = await fetchWithTimeout(url, init, timeoutMs);
  }
  return res;
}
