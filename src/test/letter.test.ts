import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLetterPrompt, lintLetter, validateLetter } from '../cv/letter.js';

const job = { company: 'Acme', title: 'Backend Engineer', description: 'Build services.', location: 'Amsterdam' };
const doc = { name: 'A B', location: 'X', experience: [], skills: [], projects: [], summary: 's' } as never;
const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ');

test('lintLetter flags the AI tells a recruiter reads as generic, and leaves plain warm prose alone', () => {
  for (const text of [
    'I spearheaded the migration.', 'I leveraged Redis.', 'A results-driven engineer.', 'Working with cutting-edge tools.',
    'A meticulous reviewer.', 'Let me delve into it.', 'Furthermore, I enjoy it.', "In today's fast-paced world, teams ship.",
    "It's not just a job, it's a mission.", 'Let that sink in.', 'It is not just a job, it is a mission.', 'We delved into it.',
  ]) assert.ok(lintLetter(text).length > 0, text);
  assert.deepEqual(lintLetter('I fixed a slow release pipeline and taught two colleagues how it works. I would love to talk about your team.'), []);
});

test('the letter prompt carries a voice sample only when the candidate gave one', () => {
  const plan = { summary: 'angle' } as never;
  assert.doesNotMatch(buildLetterPrompt(job as never, doc, plan), /VOICE SAMPLE/);
  const withVoice = buildLetterPrompt(job as never, doc, plan, 'Every time I pack my bags I hunt for local food.');
  assert.match(withVoice, /VOICE SAMPLE/);
  assert.match(withVoice, /pack my bags/);
});

test('a short letter is the target: about 100 to 190 words', () => {
  const ok = (n: number) => validateLetter({ salutation: 'Dear Acme,', paragraphs: [words(n / 3), words(n / 3), words(n / 3)], signoff: 'Thanks,' }, job as never).errors;
  assert.deepEqual(ok(150), []);
  assert.match(ok(60).join(' '), /too short/);
  assert.match(ok(260).join(' '), /too long/);
});

test('toWinAnsi drops diacritics and unencodable marks without leaving stray question marks', async () => {
  const { toWinAnsi } = await import('../cv/text.js');
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
  const ok = (c: string) => font.getCharacterSet().includes(c.codePointAt(0)!);
  assert.equal(toWinAnsi('Timișoara, Țară', ok), 'Timisoara, Tara');
  assert.equal(toWinAnsi('Łódź İstanbul', ok), 'Lódz Istanbul');
  assert.equal(toWinAnsi('café – “ok” €5', ok), 'café – “ok” €5');
  assert.equal(toWinAnsi('Cafe\u0301 Ștefan', ok), 'Café Stefan'); // decomposed input
  assert.equal(toWinAnsi('ship it 🚀', ok), 'ship it ?');
  assert.equal(toWinAnsi('👨\u200d💻 ❤\ufe0f', ok), '? ?'); // emoji sequences collapse to one mark
  assert.equal(toWinAnsi('ﬁne 5\u2009km', ok), 'fine 5 km');
});

test('a cover letter with Romanian text renders instead of throwing', async () => {
  const { renderLetterPdf } = await import('../cv/letter-render.js');
  const res = await renderLetterPdf({ ...(doc as object), contact: { email: 'a@b.c' } } as never, {
    salutation: 'Dear Bosch team,', paragraphs: ['I would love to work in Timișoara.'], signoff: 'Warmly',
  });
  assert.ok(res.bytes.length > 500);
});
