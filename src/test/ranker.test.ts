import { test } from 'node:test';
import assert from 'node:assert/strict';
import { features, FEATURES, pairwiseAccuracy, predictLevel, learnedScore, trainRanker, MIN_RATINGS, type RankRow } from '../ranker.js';

const sample = (over: Partial<RankRow>): RankRow => ({ score: 66, verdict: 'fair', employer_class: 'product', workplace_type: 'Remote', ...over });

test('features: one number per name, base from the score or else the verdict band', () => {
  assert.equal(features(sample({})).length, FEATURES.length);
  assert.equal(features(sample({ score: 80 }))[0], 0.8);
  assert.equal(features(sample({ score: null, verdict: 'strong' }))[0], 0.88);
  const f = Object.fromEntries(FEATURES.map((name, i) => [name, features(sample({ employer_class: 'consultancy', eligibility: { remote_scope: 'one_country', requires_work_authorization: true, visa_sponsorship: null, required_languages: ['it'], seniority: 'staff' }, salary_min: 70000 }))[i]]));
  assert.deepEqual([f['consultancy'], f['scope_narrow'], f['needs_permit'], f['lang_required'], f['senior_plus'], f['pay_stated']], [1, 1, 1, 1, 1, 1]);
});

test('pairwiseAccuracy counts ordered pairs with different ratings; ties in the prediction count half', () => {
  assert.equal(pairwiseAccuracy([1, 2, 3], [0, 1, 2]), 1);
  assert.equal(pairwiseAccuracy([3, 2, 1], [0, 1, 2]), 0);
  assert.equal(pairwiseAccuracy([1, 1], [0, 3]), 0.5);
  assert.equal(pairwiseAccuracy([1, 2], [2, 2]), 0.5); // no comparable pair: no information
});

// Ratings that follow the judge's score but punish consultancies by a full level.
const world = (n: number) => Array.from({ length: n }, (_, i) => {
  const consultancy = i % 3 === 0;
  const score = 30 + ((i * 37) % 60);
  const level = Math.max(0, Math.min(3, Math.round(score / 30) - (consultancy ? 1 : 0)));
  return { row: sample({ score, verdict: score > 75 ? 'strong' : score > 50 ? 'fair' : 'weak', employer_class: consultancy ? 'consultancy' : 'product' }), level };
});

test('too few ratings: no model, and the reason says how many are needed', () => {
  const out = trainRanker(world(MIN_RATINGS - 1));
  assert.equal(out.model, null);
  assert.match(out.reason ?? '', new RegExp(String(MIN_RATINGS)));
});

test('a preference the judge misses is learned, and the model only ships because it beats the judge held-out', () => {
  const out = trainRanker(world(90));
  assert.ok(out.model, out.reason);
  assert.ok(out.model!.cv.model > out.model!.cv.baseline + 0.01, JSON.stringify(out.model!.cv));
  const consultancy = out.model!.weights[FEATURES.indexOf('consultancy')]!;
  assert.ok(consultancy < -0.3, `consultancy weight ${consultancy}`);
  const product = predictLevel(out.model!, sample({ score: 60 }));
  const agency = predictLevel(out.model!, sample({ score: 60, employer_class: 'consultancy' }));
  assert.ok(agency < product);
  assert.ok(learnedScore(out.model!, sample({ score: 60 })) !== null);
});

test('ratings that only echo the judge teach nothing: no model, so the judge order stays', () => {
  const echo = Array.from({ length: 60 }, (_, i) => {
    const score = 20 + ((i * 13) % 70);
    return { row: sample({ score, verdict: 'fair' }), level: Math.min(3, Math.floor(score / 25)) };
  });
  const out = trainRanker(echo);
  assert.equal(out.model, null);
  assert.match(out.reason ?? '', /does not beat/);
});

test('an old or damaged model file gives no score instead of NaN', () => {
  const out = trainRanker(world(90));
  assert.equal(learnedScore({ ...out.model!, weights: out.model!.weights.slice(1) }, sample({})), null);
  assert.equal(learnedScore({ ...out.model!, bias: NaN }, sample({})), null);
});

test('a stated preference is never contradicted: hybrid ratings that look good still get no positive weight', () => {
  // Hybrid jobs happen to be rated higher in this sample; the candidate has said hybrid is a no.
  const data = world(90).map((s, i) => ({ ...s, row: { ...s.row, workplace_type: i % 4 === 0 ? 'Hybrid' : 'Remote' }, level: i % 4 === 0 ? Math.min(3, s.level + 1) : s.level }));
  const out = trainRanker(data);
  assert.ok(out.model, out.reason);
  const hybrid = out.model!.weights[FEATURES.indexOf('hybrid_onsite')]!;
  assert.ok(hybrid <= 1e-9, `hybrid weight ${hybrid}`);
});
