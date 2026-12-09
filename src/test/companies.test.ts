import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveCompanies, attachClass, parseCompanyClass, type CompanyRegistry } from '../export/companies.js';

const row = (company: string, over: Record<string, unknown> = {}) => ({
  company, title: 'Backend Engineer', description: 'We build things. '.repeat(30), employer_type: 'Internal', first_seen: '2026-12-01T00:00:00Z', ...over,
});

test('parseCompanyClass accepts only the known classes', () => {
  assert.equal(parseCompanyClass('{"class":"consultancy","reason":"x"}'), 'consultancy');
  assert.equal(parseCompanyClass('```json\n{"class":"product"}\n```'), 'product');
  for (const bad of ['{"class":"wizard"}', 'nonsense', '', '{"class":5}', '[]']) assert.equal(parseCompanyClass(bad), null, bad);
});

test('each unknown company is classified once, from a sample of its postings', async () => {
  const registry: CompanyRegistry = {};
  const asked: Array<{ name: string; titles: string[]; externalShare: number }> = [];
  const rows = [row('Acme'), row('Acme', { title: 'Frontend Engineer', employer_type: 'External' }), row('Beta')];
  await resolveCompanies(rows, registry, {
    classify: async (name, sample) => { asked.push({ name, ...sample }); return name === 'Acme' ? 'product' : 'consultancy'; },
    now: new Date('2026-12-10T00:00:00Z'),
  });
  assert.deepEqual(asked.map((a) => a.name).sort(), ['Acme', 'Beta']);
  assert.deepEqual(asked.find((a) => a.name === 'Acme')?.titles, ['Backend Engineer', 'Frontend Engineer']);
  assert.equal(asked.find((a) => a.name === 'Acme')?.externalShare, 0.5);
  assert.equal(registry['Acme']?.class, 'product');
  // A second run asks nothing.
  await resolveCompanies(rows, registry, { classify: async () => { throw new Error('should not be asked'); } });
});

test('an override wins over the model and over a stored class, at no cost', async () => {
  const registry: CompanyRegistry = { WenS: { class: 'product', source: 'model', checked: '2026-11-01T00:00:00Z' } };
  await resolveCompanies([row('WenS'), row('Newco')], registry, {
    classify: async () => { throw new Error('overrides must not call the model'); },
    overrides: { WenS: 'public', Newco: 'consultancy' },
  });
  assert.deepEqual([registry['WenS']?.class, registry['WenS']?.source], ['public', 'override']);
  assert.equal(registry['Newco']?.class, 'consultancy');
});

test('a failed classification is not stored, so the next run tries again', async () => {
  const registry: CompanyRegistry = {};
  await resolveCompanies([row('Flaky')], registry, { classify: async () => null });
  assert.deepEqual(registry, {});
  await resolveCompanies([row('Flaky')], registry, { classify: async () => 'recruiter' });
  assert.equal(registry['Flaky']?.class, 'recruiter');
});

test('a model answer older than 90 days is asked again', async () => {
  const registry: CompanyRegistry = { Old: { class: 'product', source: 'model', checked: '2026-08-01T00:00:00Z' } };
  await resolveCompanies([row('Old')], registry, { classify: async () => 'consultancy', now: new Date('2026-12-10T00:00:00Z') });
  assert.equal(registry['Old']?.class, 'consultancy');
});

test('a run stops after five failures in a row instead of spending itself on a dead key', async () => {
  let calls = 0;
  await resolveCompanies(Array.from({ length: 12 }, (_, i) => row(`Co${i}`)), {}, { classify: async () => { calls++; return null; } });
  assert.equal(calls, 5);
});

test('attachClass adds the class, null for an unclassified company, and tolerates prototype-like names', () => {
  const registry: CompanyRegistry = { A: { class: 'product', source: 'model', checked: 'x' } };
  assert.deepEqual(attachClass({ company: 'A' }, registry), { company: 'A', employer_class: 'product' });
  assert.deepEqual(attachClass({ company: 'Z' }, registry), { company: 'Z', employer_class: null });
  assert.equal(attachClass({ company: 'constructor' }, registry).employer_class, null);
});
