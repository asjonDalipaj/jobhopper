/**
 * Cheap style pass for generated or hand-written application text: words and constructions that read as
 * boilerplate. The fact gate cannot see these. Warnings only, never a reason to block.
 */
import type { CvDocument } from './schema.js';

const TELLS: Array<[RegExp, string]> = [
  [/at the intersection/i, 'marketing construction'],
  [/\bconverged\b/i, 'marketing construction'],
  [/\b(passionate|excited|seamless(ly)?|synerg\w+)\b|\brobust\b(?! (statistics|to ))|\bshowcase\b|\bdynamic\b(?! (sql|programming|dispatch|typing|array|dns|routing))/i, 'banned word'],
  [/\b(leverag(e|ed|es|ing)|spearhead(ed|s|ing)?|results-(driven|oriented)|cutting-edge|meticulous(ly)?|delv(e|ed|es|ing)|furthermore)\b/i, 'banned word'],
  [/\b(world-class|best-in-class|detail-oriented|hard-?working|self-starter|go-getter|team player|thought leader)\b/i, 'boilerplate'],
  [/\bresponsible for\b/i, 'boilerplate: say what you did'],
  [/\b(actionable insights?|drive (business )?value|move the needle|end-to-end ownership)\b/i, 'boilerplate'],
  [/\b(fast-paced|dynamic) (environment|world)/i, 'cliche'],
  [/in today['’]?s (fast[- ]paced|world)/i, 'cliche'],
  [/\b(strong|excellent) (communication|interpersonal) skills\b/i, 'boilerplate'],
  [/\bseasoned professional\b/i, 'boilerplate'],
  [/\bnot just\b[^.]{0,60}(,? but also\b|, it['’]?s\b|, it is\b)/i, 'not-just-but construction'],
  [/let that sink in/i, 'dramatic closer'],
  [/\bwhere \w+, \w+,? (and|&) \w+ (meet|converge|come together)\b/i, 'marketing construction'],
  [/proven track record/i, 'cliche'],
  [/aligns with/i, 'cliche'],
];

export function lintText(text: string): string[] {
  return TELLS.filter(([pattern]) => pattern.test(text)).map(([, reason]) => reason);
}

export interface LintFinding {
  where: string;
  issues: string[];
}

/** Every piece of free text in the CV document, with the place it sits. */
export function lintCvDocument(doc: Pick<CvDocument, 'summary' | 'experience' | 'projects'>): LintFinding[] {
  const parts: Array<[string, string]> = [['summary', doc.summary ?? '']];
  for (const job of doc.experience) job.bullets.forEach((b, i) => parts.push([`${job.org}: bullet ${i + 1}`, b]));
  for (const project of doc.projects) (project.bullets ?? []).forEach((b, i) => parts.push([`${project.name}: bullet ${i + 1}`, b]));
  return parts.map(([where, text]) => ({ where, issues: lintText(text) })).filter((f) => f.issues.length);
}
