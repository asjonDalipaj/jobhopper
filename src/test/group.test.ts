import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupRows } from '../export/group.js';

const text = (seed: string) => `${seed} `.repeat(200); // ~1000 chars of real text
const row = (id: string, over: Record<string, unknown> = {}) => ({
  source: 'greenhouse', external_id: id, company: 'Miratech', title: 'Senior Java Engineer',
  location: `City ${id}`, description: text('same'), verdict: 'weak', applied_at: null, first_seen: '2026-12-01', ...over,
});
const leadId = (rows: ReturnType<typeof row>[]) => groupRows(rows).find((r) => r.group_lead)?.external_id;

test('copies of one posting across locations form one group with one lead', () => {
  const out = groupRows([row('a'), row('b'), row('c')]);
  assert.equal(new Set(out.map((r) => r.group_key)).size, 1);
  assert.equal(out.filter((r) => r.group_lead).length, 1);
  const lead = out.find((r) => r.group_lead)!;
  assert.deepEqual(lead.group_locations, ['City a', 'City b', 'City c']);
  assert.deepEqual(lead.group_members, ['greenhouse-a', 'greenhouse-b', 'greenhouse-c']);
});

test('title matching ignores case and punctuation; different text or a different title is a different job', () => {
  const out = groupRows([
    row('a'), row('b', { title: 'SENIOR  Java-Engineer' }), row('c', { description: text('other') }),
    row('d', { title: 'Senior Java Engineer (Backend)' }), row('e', { title: 'Engineer C++' }), row('f', { title: 'Engineer C' }),
  ]);
  assert.equal(out[0]?.group_key, out[1]?.group_key);
  assert.notEqual(out[0]?.group_key, out[2]?.group_key);
  assert.notEqual(out[0]?.group_key, out[3]?.group_key);
  assert.notEqual(out[4]?.group_key, out[5]?.group_key);
});

test('stubs are never grouped: identical empty text does not mean the same job', () => {
  const out = groupRows([row('a', { description: '' }), row('b', { description: '' })]);
  assert.deepEqual(out.map((r) => [r.group_key, r.group_lead]), [[null, true], [null, true]]);
});

test('a per-location Salary line does not split otherwise identical copies', () => {
  const out = groupRows([row('a', { description: `Salary: EUR 50,000-60,000 Yearly\n\n${text('same')}` }), row('b', { description: `Salary: EUR 55,000-65,000 Yearly\n\n${text('same')}` })]);
  assert.equal(out[0]?.group_key, out[1]?.group_key);
});

test('the lead is the applied row, then the best verdict, then the oldest sighting, then the lowest id', () => {
  assert.equal(leadId([row('a', { verdict: 'strong' }), row('b', { applied_at: '2026-11-01', verdict: 'no' })]), 'b');
  assert.equal(leadId([row('a', { verdict: 'weak' }), row('b', { verdict: 'fair' }), row('c', { verdict: null })]), 'b');
  assert.equal(leadId([row('a', { first_seen: '2026-12-09' }), row('z', { first_seen: '2026-11-01' })]), 'z');
  assert.equal(leadId([row('b'), row('a')]), 'a');
});

test('groupRows keeps every row and its own verdict', () => {
  const out = groupRows([row('a', { verdict: 'fair' }), row('b', { verdict: 'weak' })]);
  assert.deepEqual(out.map((r) => r.verdict), ['fair', 'weak']);
});

test('group fields are recomputed: stale ones on a re-read row never survive, and re-running is stable', () => {
  const stale = { group_locations: ['Old'], group_members: ['old-1'], group_lead: true, group_key: 'x' };
  const out = groupRows([row('a', stale), row('b', stale), row('c', { ...stale, description: '' })]);
  assert.equal(out.find((r) => r.external_id === 'b')?.group_locations, undefined);
  assert.equal(out.find((r) => r.external_id === 'c')?.group_locations, undefined);
  assert.deepEqual(out.find((r) => r.external_id === 'a')?.group_locations, ['City a', 'City b']);
  assert.deepEqual(groupRows(out), out);
});

test('the same posting on two boards is one group', () => {
  const out = groupRows([row('a'), row('a', { source: 'lever' })]);
  assert.equal(out[0]?.group_key, out[1]?.group_key);
});

test('among equal copies the lead is a location the candidate can use, not the oldest sighting', () => {
  const copies = [
    row('de', { location: 'Germany', first_seen: '2026-12-01' }),
    row('pl', { location: 'Poland', first_seen: '2026-12-02' }),
    row('nl', { location: 'Amsterdam, Netherlands', first_seen: '2026-12-05' }),
  ];
  assert.equal(leadId(copies), 'nl');
  const lead = groupRows(copies).find((r) => r.group_lead)!;
  assert.deepEqual(lead.group_locations, ['Amsterdam, Netherlands', 'Germany', 'Poland']);
});

test('a better verdict or an application still beats a usable location', () => {
  const copies = (over: Record<string, unknown>) => [
    row('de', { location: 'Germany', ...over }),
    row('nl', { location: 'Amsterdam, Netherlands', verdict: 'fair' }),
  ];
  assert.equal(leadId(copies({ verdict: 'strong' })), 'de');
  assert.equal(leadId(copies({ verdict: 'fair', applied_at: '2026-12-01' })), 'de');
  assert.equal(leadId(copies({ verdict: 'fair' })), 'nl');
});

test('equal verdict and location: the higher fit score leads', () => {
  const copies = [row('a', { verdict: 'fair', score: 55 }), row('b', { verdict: 'fair', score: 70 })];
  assert.equal(leadId(copies), 'b');
});

test('the same posting listed again in the same place is a repost, with the date it first appeared', () => {
  const copies = [
    row('a', { location: 'Amsterdam', posted_at: '2026-12-08T09:00:00Z' }),
    row('b', { location: 'Amsterdam', posted_at: '2026-11-25T09:00:00Z' }),
    row('c', { location: 'Amsterdam', posted_at: '2026-11-18T09:00:00Z' }),
    row('d', { location: 'Maastricht', posted_at: '2026-12-01T09:00:00Z' }),
  ];
  const lead = groupRows(copies).find((r) => r.group_lead)!;
  assert.equal(lead.repost_count, 2);
  assert.equal(lead.group_first_posted, '2026-11-18T09:00:00Z');
});

test('copies in different places are not reposts, and a lone posting carries no repost fields', () => {
  const lead = groupRows([row('a', { location: 'Madrid', posted_at: '2026-12-08' }), row('b', { location: 'Berlin', posted_at: '2026-11-01' })]).find((r) => r.group_lead)!;
  assert.equal(lead.repost_count, 0);
  const alone = groupRows([row('x', { description: 'short' })])[0]!;
  assert.equal('repost_count' in alone, false);
});

test('the same job on two boards, or two openings posted the same day, is not a repost', () => {
  const lead = (copies: ReturnType<typeof row>[]) => groupRows(copies).find((r) => r.group_lead)!;
  assert.equal(lead([row('a', { location: 'Amsterdam', posted_at: '2026-12-08' }), row('b', { source: 'aggregator-jooble', location: 'Amsterdam', posted_at: '2026-11-01' })]).repost_count, 0);
  assert.equal(lead([row('a', { location: 'Amsterdam', posted_at: '2026-12-08' }), row('b', { location: 'Amsterdam', posted_at: '2026-12-08' })]).repost_count, 0);
  assert.equal(lead([row('a', { location: 'Amsterdam', posted_at: '2026-12-08' }), row('b', { location: 'amsterdam ', posted_at: '2026-11-20' })]).repost_count, 1);
});

test('a group lead carries the largest reappearance count of its copies', () => {
  const lead = groupRows([row('a', { location: 'Amsterdam', reappeared: 0 }), row('b', { location: 'Utrecht', reappeared: 2 })]).find((r) => r.group_lead)!;
  assert.equal((lead as unknown as { reappeared: number }).reappeared, 2);
});
