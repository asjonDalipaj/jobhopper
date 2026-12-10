/**
 * Cover letter generation. Same discipline as the CV: the model may phrase,
 * but every claim has to survive the fact gate in facts.ts.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chatJson } from '../judge/client.js';
import { getPaths } from '../storage/paths.js';
import { stripHtml } from '../sources/html.js';
import type { CvDocument } from './schema.js';
import type { TailorPlan } from './render.js';
import type { TailorJob } from './tailor.js';

const MAX_JD_CHARS = 8000;
// A short letter: a person reads it in half a minute.
const MIN_WORDS = 90;
const MAX_WORDS = 190;

export interface LetterResult {
  salutation: string;
  paragraphs: string[];
  signoff: string;
  model: string;
  fixes: string[];
  errors: string[];
}

export function buildLetterPrompt(job: TailorJob, doc: CvDocument, plan: TailorPlan, voice?: string): string {
  const summary = plan.summary || doc.summary;
  const posting = [
    `Company: ${job.company}`,
    `Title: ${job.title}`,
    job.location ? `Location: ${job.location}` : null,
    job.url ? `Link: ${job.url}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  return [
    '=== CANDIDATE CV (facts you may use) ===',
    JSON.stringify(
      {
        name: doc.name,
        location: doc.location,
        experience: doc.experience.map((j) => ({ role: j.role, org: j.org, period: `${j.start} to ${j.end}`, bullets: j.bullets })),
        skills: doc.skills,
        projects: doc.projects.map((p) => ({ name: p.name, meta: p.meta })),
      },
      null,
      1,
    ),
    '=== ANGLE ALREADY CHOSEN FOR THIS APPLICATION ===',
    summary,
    ...(voice?.trim()
      ? ['=== VOICE SAMPLE (the candidate\'s own writing: match its warmth, rhythm and word choice; do not copy its sentences or its facts) ===', voice.trim().slice(0, 3000)]
      : []),
    '=== JOB POSTING ===',
    posting,
    '',
    stripHtml(job.description ?? '').slice(0, MAX_JD_CHARS),
    '=== TASK ===',
    `Write the cover letter for this application. JSON only.`,
  ].join('\n\n');
}

const SYSTEM_PROMPT = `You write one cover letter for one job posting, for a candidate whose CV is provided.

Return ONLY a JSON object:
{
  "salutation": "Dear <company> hiring team,",
  "paragraphs": ["three short paragraphs"],
  "signoff": "Kind regards,"
}

Rules:
- About 120 to 170 words in total across the paragraphs (never over 190). Short sentences. Warm and conversational, like a note to a person you would like to meet, not a form letter. Contractions are fine. English only.
- Open with why this specific role, not with "I am writing to apply".
- Use at most two concrete things from the CV that match the posting. No inventory of skills.
- If the posting clearly asks for something the CV lacks, you may give one sentence naming it plainly as something to learn. At most one. Do not apologise or dwell.
- Never invent an employer, project, date, number, technology or achievement.
- Do not invent duration or familiarity ("over the last year", "I have followed X for years"). If the CV does not say how long, do not imply it.
- Copy technology and product names exactly as the posting spells them.
- Never write "sits at the intersection", "at the intersection of", "converged", or any sentence that describes where a role "sits". State what you did and what you would do.
- No em dashes or en dashes. Use commas, periods, colons or parentheses.
- Banned: passionate, leverage, leveraged, spearheaded, robust, seamless, showcase, dynamic, landscape, results-driven, cutting-edge, meticulous, delve, furthermore, "I am excited", "aligns with my", "proven track record", "in today's fast-paced world", "not just X, but Y", and one-line dramatic closers.
- If a VOICE SAMPLE is given, write the way it sounds. A small personal detail is welcome when the CV or the sample supports it; never invent one.
- Do not restate the CV. Do not mention "this letter".`;

const CLICHES: Array<[RegExp, string]> = [
  [/at the intersection/i, 'marketing construction'],
  [/\bconverged\b/i, 'marketing construction'],
  [/\bpassionate\b/i, 'banned word'],
  [/\bleverag(e|ed|es|ing)\b/i, 'banned word'],
  [/\bspearhead(ed|s|ing)?\b/i, 'banned word'],
  [/\bresults-driven\b/i, 'banned word'],
  [/\bcutting-edge\b/i, 'banned word'],
  [/\bmeticulous(ly)?\b/i, 'banned word'],
  [/\bdelve\b/i, 'banned word'],
  [/\bfurthermore\b/i, 'banned word'],
  [/in today.s (fast-paced|world)/i, 'cliche'],
  [/\bnot just\b[^.]{0,60}\b(but|it.s|it is)\b/i, 'not-just-but construction'],
  [/let that sink in/i, 'dramatic closer'],
  [/\bsits (right )?(at|where|between|in the)\b/i, 'marketing construction'],
  [/\bseamless(ly)?\b/i, 'banned word'],
  [/\brobust\b/i, 'banned word'],
  [/\bshowcase\b/i, 'banned word'],
  [/\bdynamic\b/i, 'banned word'],
  [/proven track record/i, 'cliche'],
  [/aligns with/i, 'cliche'],
  [/\bexcited\b/i, 'cliche'],
];

/** Cheap style pass the fact gate cannot do. Warnings only. */
export function lintLetter(text: string): string[] {
  return CLICHES.filter(([pattern]) => pattern.test(text)).map(([, reason]) => reason);
}

function repairDashes(value: string): { text: string; fixed: boolean } {
  if (!/[—–]/.test(value)) return { text: value, fixed: false };
  const text = value
    .replace(/\s*[—–]\s*([^—–]+?)\s*[—–]\s*/g, ' ($1) ')
    .replace(/\s*[—–]\s*/g, ', ')
    .replace(/\s{2,}/g, ' ');
  return { text, fixed: true };
}

/** Structural and style checks the model cannot talk its way out of. */
export function validateLetter(raw: unknown, job: TailorJob): { letter: Omit<LetterResult, 'model' | 'fixes' | 'errors'>; errors: string[]; fixes: string[] } {
  const input = (raw ?? {}) as Record<string, unknown>;
  const errors: string[] = [];
  const fixes: string[] = [];

  const paragraphs = Array.isArray(input.paragraphs) ? input.paragraphs.map(String).filter((p) => p.trim()) : [];
  if (paragraphs.length < 3) errors.push(`letter needs at least 3 paragraphs, got ${paragraphs.length}`);

  const cleaned = paragraphs.map((p) => {
    const { text, fixed } = repairDashes(p);
    if (fixed) fixes.push('paragraph: replaced em/en dashes');
    return text.trim();
  });

  const salutation = String(input.salutation ?? `Dear ${job.company} hiring team,`).trim();
  const signoff = String(input.signoff ?? 'Kind regards,').trim();

  const words = cleaned.join(' ').split(/\s+/).filter(Boolean).length;
  if (words < MIN_WORDS) errors.push(`letter is too short (${words} words, minimum ${MIN_WORDS})`);
  if (words > MAX_WORDS) errors.push(`letter is too long (${words} words, maximum ${MAX_WORDS})`);

  return { letter: { salutation, paragraphs: cleaned, signoff }, errors, fixes };
}

function parseJsonObject(raw: string): unknown {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error(`could not parse letter JSON: ${cleaned.slice(0, 200)}`);
  return JSON.parse(cleaned.slice(start, end + 1));
}

/** The candidate's own writing sample, from the private profile folder; empty when there is none. */
function loadVoice(): string {
  const file = join(getPaths().profileDir, 'voice.md');
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

export async function writeCoverLetter(
  job: TailorJob,
  doc: CvDocument,
  plan: TailorPlan,
  options: { model?: string } = {},
): Promise<LetterResult> {
  const { content, model } = await chatJson({
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: buildLetterPrompt(job, doc, plan, loadVoice()) },
    ],
    temperature: 0.3,
    model: options.model,
  });
  const { letter, errors, fixes } = validateLetter(parseJsonObject(content), job);

  return { ...letter, model, fixes, errors };
}
