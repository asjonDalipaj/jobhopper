// One list for every ATS's review loop. A match must be new since the form opened and must not follow a negation.
const CONFIRMED = [
  // Not "thank you for your interest in…": application pages open with it.
  /\bthank(s| you) for (applying|your application)\b/gi,
  /\bapplication (has been |was )?(submitted|received)\b/gi,
  /\bsuccessfully submitted\b/gi,
];
const NEGATION = /\b(not|n['’]t|fail(ed|ure)?|unable|cannot|could not|once|when|after|until|will)\b/i;

/**
 * Does the page text say the application went through? `baseline` is the page as it was when the form opened:
 * wording already there (a job ad's footer, FAQ copy) cannot be the confirmation.
 */
export function isConfirmationText(text: string, baseline = ''): boolean {
  const before = baseline.toLowerCase();
  for (const re of CONFIRMED) {
    for (const m of text.matchAll(re)) {
      // Only the same sentence can negate it: "We will be in touch. Thank you for applying" is still a confirmation.
      const lead = text.slice(Math.max(0, (m.index ?? 0) - 30), m.index ?? 0).split(/[.!?\n]/).pop() ?? '';
      if (NEGATION.test(lead) || before.includes(m[0].toLowerCase())) continue;
      return true;
    }
  }
  return false;
}

/** The path of a URL, or '' when it is not one (a closing page can report an empty URL). */
export function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return '';
  }
}
