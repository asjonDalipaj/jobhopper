const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

const decode = (text: string) =>
  text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (all, hex, dec, name) => {
    if (name) return NAMED[name.toLowerCase()] ?? all;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return Number.isInteger(code) && code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : all;
  });

const strip = (html: string) =>
  html
    .replace(/<(script|style)\b[\s\S]{0,50000}?<\/\1>/gi, '')
    .replace(/<li\b[^>]{0,500}>/gi, '• ')
    .replace(/<br\s*\/?>|<\/(p|div|h[1-6]|ul|ol|tr|table)>/gi, '\n\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<\/?[a-z][^>]{0,500}>/gi, '');

/** A job description as text: ATS feeds ship HTML, sometimes escaped twice, and the card shows it as plain text. */
export function plainText(raw?: string | null): string {
  if (!raw) return '';
  let text = decode(strip(raw));
  // Entity-escaped markup (&lt;p&gt;) only becomes tags after the first decode, so strip once more when it did.
  if (/<\/?[a-z][^>]{0,500}>/i.test(text)) text = decode(strip(text));
  return text.split('\n').map((line) => line.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
