import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeFtsQuery } from '../db/jobs-repo.js';
import { stripHtml, htmlToPlainText } from '../sources/html.js';
import { guessWorkplace, guessEmployment } from '../sources/types.js';
import { isSoftware } from '../sources/remotive.js';
import { isJob } from '../sources/remoteok.js';
import { isTargetMarket, isMarketEligible, isRemoteEligible, isFresh, isRelevantRole, isLowYieldTitle, isJudgeFresh, JUDGE_MAX_AGE_DAYS, purgeReason, targetCountryOf, MAX_JOB_AGE_DAYS, UNSEEN_RETENTION_DAYS } from '../market.js';
import { judgeLimit } from '../sources/scan.js';
import { mergeSnapshotRows, normalizePostedAt, inSnapshotScope, sortRowsByPostedAt, snapshotMetadata, listFromJson, apiJobRow } from '../export/html.js';
import { parseJobMetadata, parseMetadataReply } from '../judge/openrouter.js';
import { metadataFromRow } from '../db/seed.js';

type SnapRow = {
  source: string;
  external_id: string;
  verdict: string | null;
  reasoning: string | null;
  applied_at: string | null;
  first_seen?: string | null;
  last_seen?: string | null;
  model?: string | null;
  skills?: string[] | null;
  language?: string | null;
  employer_type?: string | null;
  extraction_model?: string | null;
};
import { ashbyLocations } from '../sources/ashby.js';
import { greenhousePostedAt } from '../sources/greenhouse.js';

test('ashbyLocations joins primary and secondary locations as plain strings', () => {
  const job = {
    location: 'Paris',
    secondaryLocations: [{ location: 'Lisbon', address: { postalAddress: { addressCountry: 'Portugal' } } }, { location: 'Amsterdam' }],
  };
  assert.equal(ashbyLocations(job), 'Paris; Lisbon; Amsterdam');
  assert.equal(ashbyLocations({ location: 'Madrid' }), 'Madrid');
  assert.equal(ashbyLocations({ location: undefined, secondaryLocations: [] }), '');
  assert.ok(!ashbyLocations(job).includes('[object Object]'));
});

test('sanitizeFtsQuery strips special characters and prefixes wildcards', () => {
  assert.equal(sanitizeFtsQuery('c++'), '"c"*');
  assert.equal(sanitizeFtsQuery('full-stack/backend'), '"full"* "stack"* "backend"*');
  assert.equal(sanitizeFtsQuery('node.js & typescript'), '"node"* "js"* "typescript"*');
  assert.equal(sanitizeFtsQuery(''), '""');
  assert.equal(sanitizeFtsQuery('!!!'), '""');
});

test('stripHtml removes tags and decodes entities', () => {
  assert.equal(stripHtml('<p>Hello &amp; bye</p>'), 'Hello & bye');
  assert.equal(stripHtml('a&nbsp; b&#39;c'), 'a b\'c');
  assert.equal(stripHtml('<b>X</b>   <i>Y</i>'), 'X Y');
  assert.equal(stripHtml(''), '');
});

test('htmlToPlainText keeps paragraph/list structure and strips markup', () => {
  assert.equal(
    htmlToPlainText('<p><strong>Title</strong></p><ul><li>A</li><li>B</li></ul>'),
    'Title\n\n• A\n• B',
  );
  assert.equal(htmlToPlainText('a<br>b'), 'a\nb');
  assert.equal(htmlToPlainText('<p style="x">Bye &amp; hi</p>'), 'Bye & hi');
  assert.equal(htmlToPlainText(''), '');
});

test('guessWorkplace returns Remote/Hybrid/On-site or null', () => {
  assert.equal(guessWorkplace('Remote - Europe'), 'Remote');
  assert.equal(guessWorkplace('Hybrid in Amsterdam'), 'Hybrid');
  assert.equal(guessWorkplace('on-site'), 'On-site');
  assert.equal(guessWorkplace(undefined), null);
  assert.equal(guessWorkplace('Somewhere'), null);
});

test('guessEmployment returns a type keyword or null', () => {
  assert.equal(guessEmployment('Full-time contract'), 'Contract');
  assert.equal(guessEmployment('full time'), 'Full-time');
  assert.equal(guessEmployment('part-time'), 'Part-time');
  assert.equal(guessEmployment('Internship'), 'Intern');
  assert.equal(guessEmployment(''), null);
});

test('isSoftware keeps real software roles and rejects junk', () => {
  assert.equal(isSoftware({ title: 'Senior Backend Engineer', tags: [] }), true);
  assert.equal(isSoftware({ title: 'Full-stack Developer', tags: [] }), true);
  assert.equal(isSoftware({ title: 'Frontend Engineer', tags: [] }), true);
  assert.equal(isSoftware({ title: 'Sales Account Manager', tags: ['sales'] }), false);
  assert.equal(isSoftware({ title: 'Office ', tags: ['marketing'] }), false);
});

test('isJob requires a non-empty position', () => {
  assert.equal(isJob({ position: 'Backend Engineer', slug: 'x', company: 'C' }), true);
  assert.equal(isJob({ slug: 'x' }), false); // no position
  assert.equal(isJob({ position: '', slug: 'x' }), false); // empty position
  assert.equal(isJob({ legal: 'meta' }), false); // metadata record
  assert.equal(isJob(null), false);
});

test('isTargetMarket matches Italy/Spain/Netherlands substrings, case-insensitively', () => {
  assert.equal(isTargetMarket('Milan, Italy'), true);
  assert.equal(isTargetMarket('Madrid, spain'), true);
  assert.equal(isTargetMarket('Amsterdam, NETHERLANDS'), true);
  assert.equal(isTargetMarket('Milano'), true);
  assert.equal(isTargetMarket('Madrid'), true);
  assert.equal(isTargetMarket('Utrecht, Nederland'), true);
  assert.equal(isTargetMarket('Bergamo, Lombardia'), true);
  assert.equal(isTargetMarket('Italian Republic'), true);
  assert.equal(isTargetMarket('Bari, Puglia'), true);
  assert.equal(isTargetMarket('Trento'), true);
  assert.equal(isTargetMarket('Berlin, Germany'), false);
  assert.equal(isTargetMarket(''), false);
  assert.equal(isTargetMarket(null), false);
  assert.equal(isTargetMarket(undefined), false);
});

test('isTargetMarket matches whole words only (no substring false positives)', () => {
  assert.equal(isTargetMarket('Manufacturing & Distribution'), false); // contains "turin"
  assert.equal(isTargetMarket('Remote - Manufacturing'), false);
  assert.equal(isTargetMarket('Bolognaise Foods'), false); // contains "bologna"
  assert.equal(isTargetMarket('Romania'), false); // contains "roma"
  assert.equal(isTargetMarket('Barilla'), false); // contains "bari"
  assert.equal(isTargetMarket('Parmalat'), false); // contains "parma"
  assert.equal(isTargetMarket('Marchetti Srl'), false); // contains "marche"
  assert.equal(isTargetMarket('Torino, Italy'), true);
  assert.equal(isTargetMarket('Remote (Italia)'), true);
  assert.equal(isTargetMarket('Barcelona, España'), true);
});

test('isTargetMarket reads ISO country codes, but only in country position', () => {
  // Feeds write the code, not the name (SuccessFactors: "Amersfoort, NL, 3818 LN").
  assert.equal(isTargetMarket('Amersfoort, NL, 3818 LN'), true);
  assert.equal(isTargetMarket('Amsterdam, NL, 1018 JA'), true);
  assert.equal(isTargetMarket('Milan, IT'), true);
  assert.equal(isTargetMarket('Bologna, IT 40121'), true);
  assert.equal(isTargetMarket('Madrid, ES'), true);
  assert.equal(isTargetMarket('IT'), true);
  // Prose must not become a country.
  assert.equal(isTargetMarket('IT Support, London'), false);
  assert.equal(isTargetMarket('DES MOINES'), false);
  assert.equal(isTargetMarket('NLA Tower, Croydon'), false);
  assert.equal(isTargetMarket('Dublin, IE'), false);
  // A department after a comma is not a country: "IT, London" is a UK role.
  assert.equal(isTargetMarket('IT, London'), false);
  assert.equal(isTargetMarket('IT, Sales'), false);
  // Deliberately not matched: "Remote (IT)" and "Customer Support (IT)" are the
  // same shape, and keeping a UK department out of the Italy market is worth
  // more than catching the rare bracketed code.
  assert.equal(isTargetMarket('Remote (IT)'), false);
});

test('targetCountryOf attributes ISO-coded locations to a market', () => {
  assert.equal(targetCountryOf('Amsterdam, NL'), 'Netherlands');
  assert.equal(targetCountryOf('Bologna, IT 40121'), 'Italy');
  assert.equal(targetCountryOf('Madrid, ES'), 'Spain');
  assert.equal(targetCountryOf('Berlin, Germany'), null);
  assert.equal(targetCountryOf('Customer Support (IT)'), null);
  assert.equal(targetCountryOf(''), null);
});

test('isRemoteEligible admits remote roles based anywhere in the EU/EEA', () => {
  assert.equal(isRemoteEligible('Remote - Germany', null), true);
  assert.equal(isRemoteEligible('Remote, Poland', null), true);
  assert.equal(isRemoteEligible('Berlin, Germany', 'Remote'), true);
  assert.equal(isRemoteEligible('Remote; Europe; Switzerland; Poland; United Kingdom', null), true);
  assert.equal(isRemoteEligible('Work from Home - Portugal', null), true);
  assert.equal(isRemoteEligible('EMEA, remote', null), true);
  assert.equal(isRemoteEligible('Warsaw (Remote)', null), true);
});

test('isRelevantRole admits product, reliability and language-named engineers, not bare "developer" or plant roles', () => {
  for (const title of ['Senior Product Engineer I - Node & Angular', 'Senior Database Reliability Engineer', "Senior DevOp's Engineer", 'Senior Java Developer (blockchain)', 'JavaScript Developer', 'Node.js Developer', 'Senior C# Developer']) {
    assert.equal(isRelevantRole(title), true, title);
  }
  for (const title of ['Business Developer', 'Junior Java Developer', 'Go-to-market Manager', 'Java Developer Advocate', 'Mechanical Product Engineer', 'Maintenance Reliability Engineer']) {
    assert.equal(isRelevantRole(title), false, title);
  }
});

test('a location that is only a region (EMEA, Europe, EU) is a remote role: nobody has an office there', () => {
  assert.equal(isMarketEligible('EMEA', null), true);
  assert.equal(isMarketEligible('Europe', null), true);
  assert.equal(isMarketEligible('EU', null), true);
  assert.equal(isMarketEligible('Europe / EMEA', null), true);
  assert.equal(isMarketEligible('European Union', null), true);
  assert.equal(isMarketEligible('EMEA, Dubai', null), false, 'a region next to an office city is not region-only');
  assert.equal(isMarketEligible('APAC', null), false);
  assert.equal(isMarketEligible('Europe', 'Onsite'), false, 'the board says it is an office job');
  assert.equal(isMarketEligible('EMEA', 'Hybrid'), false);
  assert.equal(isMarketEligible('Europe or', null), false, 'a region has to end the string');
});

test('a remote marker in the title counts when the location is already in the EU', () => {
  assert.equal(isMarketEligible('Rabat, Marokko; Sofia, Bulgarien', null, 'Senior DevOps Engineer / SRE (100% Remote)'), true);
  assert.equal(isMarketEligible('Berlin, Germany', null, 'Backend Engineer - Remote'), true);
  assert.equal(isMarketEligible('Berlin, Germany', null, 'Backend Engineer (Remote, EU)'), true);
  assert.equal(isMarketEligible('Berlin, Germany', null, 'Remote Sensing Engineer'), false, '"remote" in a product name is not a work arrangement');
  assert.equal(isMarketEligible('Berlin, Germany', null, 'Backend Engineer'), false);
  assert.equal(isMarketEligible('Bangalore, India', null, 'Backend Engineer (Remote)'), false, 'the title never supplies the geography');
  assert.equal(isRemoteEligible('Berlin, Germany', null, 'Platform Engineer - Remote'), true);
  for (const title of ['Engineer (Non-Remote)', 'Engineer (No remote)', 'Engineer (Not fully remote)', 'Engineer (Hybrid/Remote)', 'Lead (Remote Sensing)', 'Manager (Remote Team Lead)', 'Engineer, not fully remote', 'Engineer - Remote Sensing']) {
    assert.equal(isRemoteEligible('Berlin, Germany', null, title), false, title);
  }
  assert.equal(isRemoteEligible('Berlin, Germany', 'Hybrid', 'Backend Engineer - Remote'), false, 'the title never overrides the board\'s own on-site or hybrid label');
  assert.equal(isRemoteEligible('Berlin, Germany', 'Remote', 'Backend Engineer'), true);
});

test('purgeReason reads a remote marker in the title like the scan does', () => {
  const now = new Date('2026-01-31T00:00:00Z');
  const row = { location: 'Berlin, Germany', postedAt: '2026-01-30', lastSeen: '2026-01-30', judged: false };
  assert.equal(purgeReason({ ...row, title: 'Backend Engineer (Remote)' }, now), null);
  assert.equal(purgeReason({ ...row, title: 'Remote Sensing Engineer Backend' }, now), 'off-market');
});

test('isRemoteEligible reads "Home based" (Canonical) as remote, but not an office or a worldwide-only role', () => {
  assert.equal(isRemoteEligible('Home based - EMEA', null), true);
  assert.equal(isRemoteEligible('Home Based - Americas; Home based - EMEA', null), true);
  assert.equal(isRemoteEligible('Home based - Worldwide', null), false, 'no geography to judge');
  assert.equal(isRemoteEligible('Office Based - London, UK', null), false);
});

test('isRemoteEligible rejects non-remote and non-EU postings', () => {
  // No remote marker: an on-site German role is not doable from Italy.
  assert.equal(isRemoteEligible('Berlin, Germany', 'Onsite'), false);
  assert.equal(isRemoteEligible('Berlin, Germany', null), false);
  // Remote, but outside the EU.
  assert.equal(isRemoteEligible('Remote - United States', null), true); // US remote is in scope now
  assert.equal(isRemoteEligible('Remote (India)', null), false);
  // A bare "Remote" names no geography, so it is not enough on its own.
  assert.equal(isRemoteEligible('Remote', 'Remote'), false);
  assert.equal(isRemoteEligible('', 'Remote'), false);
  assert.equal(isRemoteEligible(null, null), false);
});

test('isMarketEligible = target market OR remote in the EU', () => {
  assert.equal(isMarketEligible('Milano', 'Onsite'), true);
  assert.equal(isMarketEligible('Remote - Germany', null), true);
  assert.equal(isMarketEligible('Berlin, Germany', 'Onsite'), false);
  assert.equal(isMarketEligible('Manufacturing & Distribution', 'Onsite'), false);
});

test('purgeReason keeps a remote EU row instead of calling it off-market', () => {
  const now = new Date('2026-01-31T00:00:00Z');
  const row = { title: 'Backend Engineer', postedAt: '2026-01-30', lastSeen: '2026-01-30', judged: false };
  assert.equal(purgeReason({ ...row, location: 'Remote - Germany' }, now), null);
  assert.equal(purgeReason({ ...row, location: 'Berlin, Germany', workplaceType: 'Onsite' }, now), 'off-market');
});

test('isFresh accepts dates within the ingest floor and rejects stale/missing/invalid dates', () => {
  const now = new Date('2026-01-31T00:00:00Z');
  assert.equal(isFresh(new Date('2026-01-30T00:00:00Z').toISOString(), now), true);
  const justOutside = new Date(now.getTime() - (MAX_JOB_AGE_DAYS + 1) * 86400000).toISOString();
  assert.equal(isFresh(justOutside, now), false);
  assert.equal(isFresh(null, now), false);
  assert.equal(isFresh(undefined, now), false);
  assert.equal(isFresh('not-a-date', now), false);
  // A live posting older than the old 3-day window is still ingestible: age is a
  // rank now, not a delete.
  assert.equal(isFresh(new Date(now.getTime() - 20 * 86400000).toISOString(), now), true);
});

test('purgeReason keeps live unjudged rows regardless of posting age', () => {
  const now = new Date('2026-11-13T12:00:00Z');
  const seenNow = new Date(now.getTime() - 3600_000).toISOString();
  const postedLongAgo = new Date(now.getTime() - 20 * 86400000).toISOString();
  // The whole point of the 2026-11-13 change: a role posted 20 days ago that the
  // board still returns is NOT stale.
  assert.equal(purgeReason({ location: 'Milan', title: 'Backend Engineer', postedAt: postedLongAgo, lastSeen: seenNow, judged: false }, now), null);
});

test('purgeReason drops rows past the retention or ingest floor', () => {
  const now = new Date('2026-11-13T12:00:00Z');
  const old = (days: number) => new Date(now.getTime() - days * 86400000).toISOString();
  const base = { location: 'Milan', title: 'Backend Engineer' };
  // Board stopped returning it for longer than the retention window.
  assert.equal(purgeReason({ ...base, postedAt: old(20), lastSeen: old(UNSEEN_RETENTION_DAYS + 1), judged: false }, now), 'unseen');
  // Still seen, but past the ingest floor.
  assert.equal(purgeReason({ ...base, postedAt: old(MAX_JOB_AGE_DAYS + 1), lastSeen: old(1), judged: false }, now), 'stale');
  // Exactly on the boundary is not stale (inclusive, like isFresh).
  assert.equal(purgeReason({ ...base, postedAt: old(MAX_JOB_AGE_DAYS), lastSeen: old(1), judged: false }, now), null);
  // Unknown last_seen (pre-last_seen rows) falls back to the posted floor.
  assert.equal(purgeReason({ ...base, postedAt: old(MAX_JOB_AGE_DAYS + 1), lastSeen: null, judged: false }, now), 'stale');
  assert.equal(purgeReason({ ...base, postedAt: old(2), lastSeen: null, judged: false }, now), null);
  // Unparsable last_seen is unknown, not old.
  assert.equal(purgeReason({ ...base, postedAt: old(2), lastSeen: 'nonsense', judged: false }, now), null);
});

test('purgeReason never touches judged or applied history', () => {
  const now = new Date('2026-11-13T12:00:00Z');
  const old = (days: number) => new Date(now.getTime() - days * 86400000).toISOString();
  const base = { location: 'Milan', title: 'Backend Engineer', postedAt: old(60), lastSeen: old(30) };
  assert.equal(purgeReason({ ...base, judged: true }, now), null);
  assert.equal(purgeReason({ ...base, judged: false, appliedAt: old(10) }, now), null);
  // Off-market junk still goes unless applied — even when judged.
  assert.equal(purgeReason({ location: 'Berlin', title: 'Sales Manager', postedAt: old(2), lastSeen: old(1), judged: false }, now), 'off-market');
  assert.equal(purgeReason({ location: 'Berlin', title: 'Sales Manager', postedAt: old(60), lastSeen: old(30), appliedAt: old(1), judged: true }, now), null);
});

test('isRelevantRole keeps engineering and music titles, rejects unrelated roles', () => {
  assert.equal(isRelevantRole('Senior Backend Engineer'), true);
  assert.equal(isRelevantRole('Music Producer'), true);
  assert.equal(isRelevantRole('Audio Engineer'), true);
  assert.equal(isRelevantRole('Sviluppatore Backend'), true);
  assert.equal(isRelevantRole('Sviluppatore Full Stack'), true);
  assert.equal(isRelevantRole('Ingegnere Informatico'), true);
  assert.equal(isRelevantRole('Programmatore Java'), true);
  assert.equal(isRelevantRole('Ingegnere Civile'), false);
  assert.equal(isRelevantRole('Impiegato Amministrativo'), false);
  assert.equal(isRelevantRole('Mechanical Engineer'), false);
  assert.equal(isRelevantRole('Sales Engineer'), false);
  assert.equal(isRelevantRole('Engineering Manager'), false);
  assert.equal(isRelevantRole('Business Developer'), false);
  assert.equal(isRelevantRole('Content Creator & Strategist'), false);
  assert.equal(isRelevantRole('Software Engineer Intern'), false);
  assert.equal(isRelevantRole('Junior Cloud Engineer'), false);
  assert.equal(isRelevantRole('Mobile Engineer'), true);
  assert.equal(isRelevantRole('Cloud Engineer'), true);
  assert.equal(isRelevantRole('Site Reliability Engineer'), true);
  assert.equal(isRelevantRole('QA Automation Engineer'), true);
  assert.equal(isRelevantRole('Desarrollador Backend'), true);
  assert.equal(isRelevantRole('Ontwikkelaar Java'), true);
  assert.equal(isRelevantRole('Ingeniero Civil'), false);
  assert.equal(isRelevantRole('PSICÓLOGOS SANITARIOS GENERALES'), false);
  assert.equal(isRelevantRole('FARMACÉUTICO/A ADJUNTO'), false);
  assert.equal(isRelevantRole('TÈCNICS/ES D\'ATENCIÓ SOCIOSANITÀRIA'), false);
  assert.equal(isRelevantRole('iOS Developer'), true);
  assert.equal(isRelevantRole('QA Automation Engineer'), true);
  assert.equal(isRelevantRole('Sales Development Representative'), false);
  assert.equal(isRelevantRole('Product Manager'), false);
});

test('sortRowsByPostedAt puts the newest posting first and undated rows last', () => {
  const sorted = sortRowsByPostedAt([
    { posted_at: '2026-10-07', first_seen: '2026-10-08' },
    { posted_at: '2026-11-02', first_seen: '2026-11-02' },
    { posted_at: null, first_seen: '2026-11-01' },
  ]);
  assert.deepEqual(sorted.map((row) => row.posted_at), ['2026-11-02', '2026-10-07', null]);
});

test('inSnapshotScope keeps current-gate roles and applied rows only', () => {
  assert.equal(inSnapshotScope({ location: 'Milan', title: 'Backend Engineer', applied_at: null }), true);
  assert.equal(inSnapshotScope({ location: 'Milan', title: 'Mechanical Engineer', applied_at: null }), false);
  assert.equal(inSnapshotScope({ location: 'Berlin', title: 'Backend Engineer', applied_at: null }), false);
  assert.equal(inSnapshotScope({ location: 'Berlin', title: 'Mechanical Engineer', applied_at: '2026-01-01' }), true);
  assert.equal(inSnapshotScope({ location: 'Milan, Italy; [object Object]', title: 'Backend Engineer', applied_at: null }), false);
});

test('inSnapshotScope keeps the remote-EU roles the scan now admits', () => {
  assert.equal(inSnapshotScope({ location: 'Remote - Germany', title: 'Backend Engineer', applied_at: null }), true);
  assert.equal(
    inSnapshotScope({ location: 'Berlin, Germany', workplace_type: 'Remote', title: 'Backend Engineer', applied_at: null }),
    true,
  );
  assert.equal(
    inSnapshotScope({ location: 'Berlin, Germany', workplace_type: 'Onsite', title: 'Backend Engineer', applied_at: null }),
    false,
  );
  // The extractor's label is the fallback when the board had none.
  assert.equal(
    inSnapshotScope({ location: 'Porto, Portugal', extracted_workplace_type: 'Remote', title: 'Backend Engineer', applied_at: null }),
    true,
  );
});

test('mergeSnapshotRows dedupes on source+external_id and prefers a fresh verdict', () => {
  const existing: SnapRow[] = [{ source: 'a', external_id: '1', verdict: 'strong', reasoning: 'old', applied_at: null }];
  const fresh: SnapRow[] = [{ source: 'a', external_id: '1', verdict: 'no', reasoning: 'new', applied_at: null }];
  const out = mergeSnapshotRows(existing, fresh);
  assert.equal(out.length, 1);
  assert.equal(out[0].verdict, 'no'); // fresh re-judgment wins over the stored one
});

test('mergeSnapshotRows preserves verdict and applied_at from the previous snapshot', () => {
  const existing: SnapRow[] = [{ source: 'a', external_id: '1', verdict: 'strong', reasoning: 'why', applied_at: '2026-10-11T10:00:00Z' }];
  const fresh: SnapRow[] = [{ source: 'a', external_id: '1', verdict: null, reasoning: null, applied_at: null }];
  const out = mergeSnapshotRows(existing, fresh);
  assert.equal(out[0].verdict, 'strong');
  assert.equal(out[0].reasoning, 'why');
  assert.equal(out[0].applied_at, '2026-10-11T10:00:00Z');
});

test('mergeSnapshotRows lets a fresher applied_at win over the stored one', () => {
  const existing: SnapRow[] = [{ source: 'a', external_id: '1', verdict: null, reasoning: null, applied_at: '2026-10-11T10:00:00Z' }];
  const fresh: SnapRow[] = [{ source: 'a', external_id: '1', verdict: null, reasoning: null, applied_at: '2026-10-12T00:00:00Z' }];
  const out = mergeSnapshotRows(existing, fresh);
  assert.equal(out[0].applied_at, '2026-10-12T00:00:00Z');
});

test('mergeSnapshotRows preserves first_seen from the previous snapshot', () => {
  const existing: SnapRow[] = [{ source: 'a', external_id: '1', verdict: null, reasoning: null, applied_at: null, first_seen: '2026-10-01T00:00:00Z' }];
  const fresh: SnapRow[] = [{ source: 'a', external_id: '1', verdict: null, reasoning: null, applied_at: null, first_seen: null }];
  const out = mergeSnapshotRows(existing, fresh);
  assert.equal(out[0].first_seen, '2026-10-01T00:00:00Z');
  // and a genuinely new row keeps its fresh stamp
  const fresh2: SnapRow[] = [...fresh, { source: 'a', external_id: '9', verdict: null, reasoning: null, applied_at: null, first_seen: '2026-10-11T00:00:00Z' }];
  const out2 = mergeSnapshotRows(existing, fresh2);
  assert.equal(out2.find((r) => r.external_id === '9')?.first_seen, '2026-10-11T00:00:00Z');
});

test('mergeSnapshotRows never rewinds last_seen, so liveness survives a stale re-export', () => {
  const existing: SnapRow[] = [
    { source: 'a', external_id: '1', verdict: null, reasoning: null, applied_at: null, last_seen: '2026-11-12T10:00:00.000Z' },
  ];
  const fresh: SnapRow[] = [
    { source: 'a', external_id: '1', verdict: null, reasoning: null, applied_at: null, last_seen: '2026-11-10T10:00:00.000Z' },
  ];
  assert.equal(mergeSnapshotRows(existing, fresh)[0].last_seen, '2026-11-12T10:00:00.000Z');
  // A newer scan stamps forward.
  const newer: SnapRow[] = [{ ...fresh[0], last_seen: '2026-11-13T10:00:00.000Z' }];
  assert.equal(mergeSnapshotRows(existing, newer)[0].last_seen, '2026-11-13T10:00:00.000Z');
  // A row with no last_seen inherits the stored one instead of losing it.
  const unknown: SnapRow[] = [{ ...fresh[0], last_seen: null }];
  assert.equal(mergeSnapshotRows(existing, unknown)[0].last_seen, '2026-11-12T10:00:00.000Z');
});

test('mergeSnapshotRows keeps the judging model when the fresh row has none', () => {
  // Seeding restores verdicts from the snapshot; an export must not blank out
  // which model produced them.
  const existing: SnapRow[] = [
    { source: 'a', external_id: '1', verdict: 'fair', reasoning: 'why', applied_at: null, model: 'deepseek-v4-flash' },
  ];
  const fresh: SnapRow[] = [
    { source: 'a', external_id: '1', verdict: 'fair', reasoning: 'why', applied_at: null, model: null },
  ];
  assert.equal(mergeSnapshotRows(existing, fresh)[0].model, 'deepseek-v4-flash');
});

test('greenhousePostedAt prefers first_published over a bulk-edited updated_at', () => {
  // Real case: an entire board shares one updated_at, so freshness was fiction.
  assert.equal(
    greenhousePostedAt({ first_published: '2026-09-18T03:31:23-04:00', updated_at: '2026-11-03T08:19:04-05:00' }),
    '2026-09-18T03:31:23-04:00',
  );
  assert.equal(greenhousePostedAt({ updated_at: '2026-11-03T08:19:04-05:00' }), '2026-11-03T08:19:04-05:00');
  assert.equal(greenhousePostedAt({}), null);
});

test('mergeSnapshotRows keeps rows only present in one side and dedupes across', () => {
  const existing: SnapRow[] = [{ source: 'a', external_id: '2', verdict: 'fair', reasoning: null, applied_at: null }];
  const fresh = [
    { source: 'a', external_id: '1', verdict: null, reasoning: null, applied_at: null },
    { source: 'a', external_id: '2', verdict: null, reasoning: null, applied_at: null },
  ];
  const out = mergeSnapshotRows(existing, fresh);
  assert.equal(out.length, 2);
  const row2 = out.find((r) => r.external_id === '2');
  assert.equal(row2?.verdict, 'fair'); // judged row preserved even though the fresh scan lost it
});
test('parseJobMetadata keeps a complete extraction intact', () => {
  const meta = parseJobMetadata(
    {
      category: 'Data and Analytics',
      locations: ['Milan, Italy', 'Rome, Italy'],
      workplace_type: 'Hybrid',
      skills: ['Python', 'dbt', 'Airflow'],
      experience_min_years: 3,
      salary: { min: 60000, max: 75000, currency: 'eur', frequency: 'Yearly' },
      language: 'EN',
      employer_type: 'Internal',
    },
    'deepseek-v4-flash',
  );
  assert.equal(meta.category, 'Data and Analytics');
  assert.deepEqual(meta.locations, ['Milan, Italy', 'Rome, Italy']);
  assert.equal(meta.workplaceType, 'Hybrid');
  assert.deepEqual(meta.skills, ['Python', 'dbt', 'Airflow']);
  assert.equal(meta.experienceMinYears, 3);
  assert.deepEqual(meta.salary, { min: 60000, max: 75000, currency: 'EUR', frequency: 'Yearly' });
  assert.equal(meta.language, 'en');
  assert.equal(meta.employerType, 'Internal');
  assert.equal(meta.model, 'deepseek-v4-flash');
});

test('parseJobMetadata clamps junk instead of trusting the model', () => {
  const meta = parseJobMetadata(
    {
      category: 'Wizardry',
      workplace_type: 'On a boat',
      skills: ['React', 'react', '  React  ', '', 42, 'Node'],
      experience_min_years: 'lots',
      salary: { min: 90000, max: 70000, currency: 'euro', frequency: 'Fortnightly' },
      language: 'english',
      employer_type: 'Agency',
    },
    'm',
  );
  assert.equal(meta.category, 'Other');
  assert.equal(meta.workplaceType, null);
  assert.deepEqual(meta.skills, ['React', 'Node']); // trimmed, deduped, non-strings dropped
  assert.equal(meta.experienceMinYears, null);
  assert.deepEqual(meta.salary, { min: 70000, max: 90000, currency: null, frequency: null }); // swapped
  assert.equal(meta.language, null);
  assert.equal(meta.employerType, null);
});

test('parseJobMetadata never invents a salary and accepts numeric strings', () => {
  assert.equal(parseJobMetadata({ salary: { min: null, max: null } }, 'm').salary, null);
  assert.equal(parseJobMetadata({ salary: 'EUR 60k' }, 'm').salary, null);
  const meta = parseJobMetadata({ salary: { min: '60000', max: '70000', currency: 'EUR', frequency: 'Yearly' } }, 'm');
  assert.deepEqual(meta.salary, { min: 60000, max: 70000, currency: 'EUR', frequency: 'Yearly' });
});

test('parseJobMetadata survives an empty or hostile payload', () => {
  for (const raw of [{}, null, 'nonsense', [], { skills: 'React', locations: 'Milan' }]) {
    const meta = parseJobMetadata(raw, 'm');
    assert.equal(meta.category, 'Other');
    assert.deepEqual(meta.skills, []);
    assert.deepEqual(meta.locations, []);
    assert.equal(meta.experienceMinYears, null);
    assert.equal(meta.salary, null);
  }
});

test('metadataFromRow only rebuilds rows that were actually enriched', () => {
  assert.equal(metadataFromRow({ source: 'a', external_id: '1', company: 'c', title: 't', location: 'Milan' }), null);
  const meta = metadataFromRow({
    source: 'a',
    external_id: '1',
    company: 'c',
    title: 't',
    location: 'Milan',
    extraction_model: 'deepseek-v4-flash',
    category: 'Software Development',
    locations: ['Milan, Italy'],
    extracted_workplace_type: 'Remote',
    skills: ['Go'],
    experience_min_years: 5,
    salary_min: 50000,
    salary_max: 60000,
    salary_currency: 'EUR',
    salary_frequency: 'Yearly',
    language: 'it',
    employer_type: 'External',
  });
  assert.equal(meta?.model, 'deepseek-v4-flash');
  assert.equal(meta?.category, 'Software Development');
  assert.deepEqual(meta?.skills, ['Go']);
  assert.deepEqual(meta?.salary, { min: 50000, max: 60000, currency: 'EUR', frequency: 'Yearly' });
  assert.equal(meta?.employerType, 'External');
  assert.equal(meta?.workplaceType, 'Remote');
});

test('mergeSnapshotRows keeps the metadata block when a fresh row has none', () => {
  const existing: SnapRow[] = [
    { source: 'a', external_id: '1', verdict: 'fair', reasoning: null, applied_at: null, extraction_model: 'm', skills: ['Go'], language: 'it', employer_type: 'Internal' },
  ];
  const fresh: SnapRow[] = [{ source: 'a', external_id: '1', verdict: 'fair', reasoning: null, applied_at: null }];
  const merged = mergeSnapshotRows<SnapRow>(existing, fresh)[0];
  assert.deepEqual(merged.skills, ['Go']);
  assert.equal(merged.language, 'it');
  assert.equal(merged.extraction_model, 'm');
  // A fresh extraction wins over the stored one.
  const reExtracted: SnapRow[] = [{ ...fresh[0], extraction_model: 'm2', skills: ['Rust'] }];
  assert.deepEqual(mergeSnapshotRows<SnapRow>(existing, reExtracted)[0].skills, ['Rust']);
});

test('snapshotMetadata projects JSON columns and tolerates junk', () => {
  const meta = snapshotMetadata({
    category: 'Engineering',
    normalized_locations: '["Milan, Italy"]',
    extracted_workplace_type: 'Onsite',
    skills: '["Go","Kubernetes"]',
    experience_min_years: 4,
    salary_min: 1,
    salary_max: 2,
    salary_currency: 'EUR',
    salary_frequency: 'Yearly',
    language: 'it',
    employer_type: 'Internal',
    extraction_model: 'm',
  });
  assert.deepEqual(meta.locations, ['Milan, Italy']);
  assert.deepEqual(meta.skills, ['Go', 'Kubernetes']);
  assert.deepEqual(listFromJson('not json'), []);
  assert.deepEqual(listFromJson('{"a":1}'), []);
  assert.deepEqual(listFromJson(null), []);
});

test('apiJobRow hands the UI arrays where the DB stores JSON strings', () => {
  // The regression: /api/jobs spread the raw row, so `skills` arrived as
  // '["Go"]' and the card's .map() blanked the entire board.
  const row = {
    description: '<p>Build things</p>',
    category: 'Engineering',
    normalized_locations: '["Milan, Italy"]',
    extracted_workplace_type: null,
    skills: '["Go","Kubernetes"]',
    experience_min_years: 3,
    salary_min: 50000,
    salary_max: 60000,
    salary_currency: 'EUR',
    salary_frequency: 'Yearly',
    language: 'it',
    employer_type: 'Internal',
    extraction_model: 'deepseek-flash',
  };
  const out = apiJobRow(row);
  assert.ok(Array.isArray(out['skills']), 'skills must be an array');
  assert.deepEqual(out['skills'], ['Go', 'Kubernetes']);
  assert.ok(Array.isArray(out['locations']), 'locations must be an array');
  assert.deepEqual(out['locations'], ['Milan, Italy']);
  assert.ok(String(out['description']).includes('Build things'));
  assert.equal(out['employer_type'], 'Internal');
});

test('purgeReason keeps an undated row, and liveness still closes it', () => {
  const now = new Date('2026-01-31T00:00:00Z');
  // An undated source carries no posted_at: age cannot be judged, so not stale.
  assert.equal(
    purgeReason(
      { location: 'Amsterdam, NL', title: 'Backend Engineer', lastSeen: '2026-01-30', judged: false, undated: true },
      now,
    ),
    null,
  );
  // The same row from a dated source is still stale - the exemption is not a
  // licence for any NULL posted_at to live forever.
  assert.equal(
    purgeReason(
      { location: 'Amsterdam, NL', title: 'Backend Engineer', lastSeen: '2026-01-30', judged: false, undated: false },
      now,
    ),
    'stale',
  );
  // The board-stopped-listing rule is still the clock.
  assert.equal(
    purgeReason({ location: 'Amsterdam, NL', title: 'Backend Engineer', lastSeen: '2026-01-10', judged: false }, now),
    'unseen',
  );
});

test('judgeLimit is small by default and honours the env override', () => {
  const before = process.env['JOBHOPPER_JUDGE_LIMIT'];
  delete process.env['JOBHOPPER_JUDGE_LIMIT'];
  assert.equal(judgeLimit(), 20);
  process.env['JOBHOPPER_JUDGE_LIMIT'] = '3';
  assert.equal(judgeLimit(), 3);
  if (before === undefined) delete process.env['JOBHOPPER_JUDGE_LIMIT'];
  else process.env['JOBHOPPER_JUDGE_LIMIT'] = before;
});

test('US remote is eligible; on-site US and ISO look-alikes are not', () => {
  // The candidate is in the EU but will take a US employer's remote role when EU
  // citizens are eligible — the judge decides that from the description.
  assert.equal(isMarketEligible('Remote (US)'), true);
  assert.equal(isMarketEligible('US Remote'), true);
  assert.equal(isMarketEligible('Remote - United States'), true);
  assert.equal(isMarketEligible('New York, NY, US (Remote)'), true);
  // On-site US stays out: the remote marker is what separates the two.
  assert.equal(isMarketEligible('New York, NY'), false);
  assert.equal(isMarketEligible('Austin, TX', 'On-site'), false);
  // A ", XX" suffix is an ISO collision, not a US signal: CA is Canada, IL Israel,
  // ID Indonesia, CO Colombia (measured). Only an explicit US token counts.
  assert.equal(isMarketEligible('Remote, CA'), false);
  assert.equal(isMarketEligible('Remote - Tel Aviv, IL'), false);
  assert.equal(isMarketEligible('Remote - Indonesia, ID'), false);
  assert.equal(isMarketEligible('Austin, TX', 'Remote'), false);
  // The pronoun must not read as the country.
  assert.equal(isMarketEligible('Async; join us anywhere'), false);
  // India is not a stand-in for Indiana, and a bare "remote" is still ambiguous.
  assert.equal(isMarketEligible('IN / Remote (IN)'), false);
  assert.equal(isMarketEligible('Remote'), false);
  // The EU path is unchanged.
  assert.equal(isMarketEligible('Berlin, Germany', 'Remote'), true);
  assert.equal(isMarketEligible('Netherlands - Breda'), true);
});

test('isFresh honours an explicit window, so a scan can ask for the last 2 days', () => {
  const now = new Date('2026-12-02T12:00:00Z');
  assert.equal(isFresh('2026-12-01T12:00:00Z', now, 2), true);
  assert.equal(isFresh('2026-11-29T12:00:00Z', now, 2), false);
  // The default stays the 30-day ingest floor.
  assert.equal(isFresh('2026-11-29T12:00:00Z', now), true);
});

test('a first-screen-only source is never purged for silence or age', () => {
  const base = { judged: false, title: 'Software Engineer', location: 'Remote (US)', postedAt: '2026-01-01T00:00:00Z', lastSeen: null };
  const now = new Date('2026-12-02T12:00:00Z');
  // The same row from a normal board goes: stale by age, or unseen when a board
  // that used to return it has gone quiet.
  assert.equal(purgeReason({ ...base, source: 'greenhouse' }, now), 'stale');
  assert.equal(purgeReason({ ...base, source: 'greenhouse', lastSeen: '2026-06-01T00:00:00Z' }, now), 'unseen');
  // From YC or Wellfound, whose adapters only ever see the first screen, it stays.
  assert.equal(purgeReason({ ...base, source: 'ycombinator' }, now), null);
  assert.equal(purgeReason({ ...base, source: 'wellfound', lastSeen: '2026-01-01T00:00:00Z' }, now), null);
});

test('mergeSnapshotRows keeps the committed score when a fresh row repeats the verdict without one', () => {
  const base = { source: 'greenhouse', external_id: '1', company: 'A', title: 'T', location: 'X' };
  const merged = mergeSnapshotRows([{ ...base, verdict: 'fair', score: 66 }] as never, [{ ...base, verdict: 'fair', score: null }] as never);
  assert.equal(merged[0]!.score, 66);
  const changed = mergeSnapshotRows([{ ...base, verdict: 'fair', score: 66 }] as never, [{ ...base, verdict: 'weak', score: null }] as never);
  assert.equal(changed[0]!.score, null, 'a changed verdict does not inherit the old score');
});

const seenRow = (id: string, lastSeen: string, extra: Record<string, unknown> = {}) =>
  ({ source: 'greenhouse', external_id: id, company: 'A', title: 'T', location: 'X', first_seen: '2026-11-01T00:00:00Z', last_seen: lastSeen, ...extra }) as never;

test('mergeSnapshotRows counts a posting that vanished for days and came back, not an ordinary re-sighting', () => {
  const existing = [seenRow('gone', '2026-12-10T00:00:00Z'), seenRow('steady', '2026-12-16T00:00:00Z'), seenRow('other', '2026-12-16T00:00:00Z')];
  const fresh = [seenRow('gone', '2026-12-16T03:00:00Z'), seenRow('steady', '2026-12-16T03:00:00Z')];
  const merged = mergeSnapshotRows(existing, fresh) as unknown as Array<{ external_id: string; reappeared?: number }>;
  assert.equal(merged.find((r) => r.external_id === 'gone')!.reappeared, 1);
  assert.ok(!merged.find((r) => r.external_id === 'steady')!.reappeared);
  const again = mergeSnapshotRows(
    [seenRow('gone', '2026-12-10T00:00:00Z', { reappeared: 1 }), seenRow('x', '2026-12-16T00:00:00Z')],
    [seenRow('gone', '2026-12-16T03:00:00Z'), seenRow('x', '2026-12-16T03:00:00Z')],
  ) as unknown as Array<{ external_id: string; reappeared?: number }>;
  assert.equal(again.find((r) => r.external_id === 'gone')!.reappeared, 2, 'the count carries and grows');
});

test('mergeSnapshotRows does not count a reappearance after an outage that hid every row', () => {
  const existing = [seenRow('a', '2026-12-10T00:00:00Z'), seenRow('b', '2026-12-10T00:00:00Z')];
  const fresh = [seenRow('a', '2026-12-16T03:00:00Z'), seenRow('b', '2026-12-16T03:00:00Z')];
  const merged = mergeSnapshotRows(existing, fresh) as unknown as Array<{ reappeared?: number }>;
  assert.ok(merged.every((r) => !r.reappeared), 'a six-day gap between runs is the pipeline, not the posting');
});

test('isLowYieldTitle names the SuccessFactors title families that never produced a strong or fair role', () => {
  for (const t of ['Medior DevOps Engineer Linux (NL)', 'Cybersecurity Engineer', 'QA Test Engineer', 'Embedded Software Engineer', 'Senior Ontwikkelaar Java', 'Softwareontwikkelaar', 'Security Architect', 'QA Test Engineer', 'DevSecOps Engineer']) {
    assert.equal(isLowYieldTitle(t), true, t);
  }
  for (const t of ['Senior Software Developer (NL)', 'Backend Engineer', 'Data Engineer Consultant', 'Cloud Engineer for AI Solutions', 'Desarrollador Senior Front', 'Software Integration Engineer Cyber', 'Software Engineer, Security Platform', 'Software Engineer (Test-Driven)', 'Data Engineer Test', 'Latest Contest Protest Engineer', 'Software Engineer, Embedded Analytics']) {
    assert.equal(isLowYieldTitle(t), false, t);
  }
  assert.equal(isLowYieldTitle(null), false);
});

test('normalizePostedAt turns every timestamp form into UTC ISO and leaves dates and junk alone', () => {
  assert.equal(normalizePostedAt('2026-12-10T04:02:39-05:00'), '2026-12-10T09:02:39.000Z');
  assert.equal(normalizePostedAt('2026-12-07T09:03:20.289+00:00'), '2026-12-07T09:03:20.289Z');
  assert.equal(normalizePostedAt('2026-12-10T11:13:48.603Z'), '2026-12-10T11:13:48.603Z');
  assert.equal(normalizePostedAt('2026-11-24 08:23:12 UTC'), '2026-11-24T08:23:12.000Z');
  assert.equal(normalizePostedAt('2026-12-07'), '2026-12-07', 'a date without a time stays a date');
  assert.equal(normalizePostedAt(null), null);
  assert.equal(normalizePostedAt('soon'), 'soon', 'unparsable text is kept, not erased');
});

test('mergeSnapshotRows writes posted_at in one format', () => {
  const base = { source: 'greenhouse', external_id: '1', company: 'A', title: 'T', location: 'X' };
  const merged = mergeSnapshotRows([{ ...base, posted_at: '2026-12-10T04:02:39-05:00' }] as never, [] as never) as unknown as Array<{ posted_at: string }>;
  assert.equal(merged[0]!.posted_at, '2026-12-10T09:02:39.000Z');
});

test('normalizePostedAt never guesses: offset-less times are UTC, loose text is left alone', () => {
  assert.equal(normalizePostedAt('2026-12-10T04:02:39'), '2026-12-10T04:02:39.000Z');
  assert.equal(normalizePostedAt('2026-12-10 04:02'), '2026-12-10T04:02:00.000Z');
  for (const text of ['Dec 3, 2026', '3 Dec 2026', 'Room 5', '2026', 'Posted 2 days ago 3']) assert.equal(normalizePostedAt(text), text, text);
  assert.equal(normalizePostedAt(normalizePostedAt('2026-12-10T04:02:39-05:00')), '2026-12-10T09:02:39.000Z', 'idempotent');
});

const NOW = new Date('2026-12-20T12:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

test('isJudgeFresh: only postings from the last 14 days are worth a judge call', () => {
  assert.equal(JUDGE_MAX_AGE_DAYS, 14);
  assert.equal(isJudgeFresh({ posted_at: daysAgo(3) }, NOW), true);
  assert.equal(isJudgeFresh({ posted_at: daysAgo(10) }, NOW), true, 'the 8 to 14 day band is judged now');
  assert.equal(isJudgeFresh({ posted_at: daysAgo(14) }, NOW), true, 'exactly 14 days is still in');
  assert.equal(isJudgeFresh({ posted_at: daysAgo(15) }, NOW), false);
  assert.equal(isJudgeFresh({ postedAt: daysAgo(20) }, NOW), false, 'the scan reads postedAt');
});

test('isJudgeFresh: an undated posting counts from when we first saw it, and unknown means new', () => {
  assert.equal(isJudgeFresh({ posted_at: null, first_seen: daysAgo(2) }, NOW), true);
  assert.equal(isJudgeFresh({ posted_at: null, first_seen: daysAgo(20) }, NOW), false);
  assert.equal(isJudgeFresh({ posted_at: 'soon', first_seen: daysAgo(20) }, NOW), false, 'unparsable falls back to first_seen');
  assert.equal(isJudgeFresh({}, NOW), true, 'a row we know nothing about was just ingested');
});

test('inSnapshotScope drops an unjudged posting that is past the judge window, but keeps judged and applied ones', () => {
  const base = { location: 'Milan', title: 'Backend Engineer', applied_at: null, source: 'ashby' };
  assert.equal(inSnapshotScope({ ...base, verdict: null, posted_at: daysAgo(3) }, NOW), true);
  assert.equal(inSnapshotScope({ ...base, verdict: null, posted_at: daysAgo(16) }, NOW), false);
  assert.equal(inSnapshotScope({ ...base, verdict: 'weak', posted_at: daysAgo(16) }, NOW), true);
  assert.equal(inSnapshotScope({ ...base, verdict: null, posted_at: daysAgo(16), applied_at: '2026-12-01' }, NOW), true);
});

test('parseMetadataReply repairs exactly one missing final brace, and nothing else', () => {
  const whole = '{"category":"Other","skills":["a","b"],"eligibility":{"remote_scope":null,"seniority":"senior"}}';
  assert.deepEqual(parseMetadataReply(whole), JSON.parse(whole));
  const short = whole.slice(0, -1);
  assert.deepEqual(parseMetadataReply(short), JSON.parse(whole), 'one closing brace missing');
  assert.deepEqual(parseMetadataReply('Here you go: ' + short + '\n'), JSON.parse(whole), 'prose before, whitespace after');
  assert.deepEqual(parseMetadataReply('{"a":"has } inside","b":{"c":1}'), { a: 'has } inside', b: { c: 1 } }, 'a brace inside a string is just text');
  // A reply that was cut off is not a reply with one brace missing: never store half a record as a whole one.
  assert.throws(() => parseMetadataReply('{"a":["x","y"'), /could not parse metadata JSON/, 'cut inside an array');
  assert.throws(() => parseMetadataReply('{"salary":{"min":12000,"max":15'), /could not parse metadata JSON/, 'cut inside a number');
  assert.throws(() => parseMetadataReply('{"a":{"b":1},"c":[1,2'), /could not parse metadata JSON/, 'keys lost after the last brace');
  assert.throws(() => parseMetadataReply('{"a":{"b":1}\n```'), /could not parse metadata JSON/, 'text after the last brace');
  assert.throws(() => parseMetadataReply('{"a":[1,2}'), /could not parse metadata JSON/, 'mismatched closer');
  assert.throws(() => parseMetadataReply('no json here'), /could not parse metadata JSON/);
});
