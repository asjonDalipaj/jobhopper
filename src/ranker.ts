import { bandScore } from './judge/openrouter.js';
import type { Verdict } from './db/types.js';
import type { Eligibility } from './eligibility.js';

/**
 * The tiny learned re-ranker: a ridge regression from a handful of facts about a job to the level
 * (no/weak/fair/strong = 0-3) the candidate would give it. Trained on hand ratings only. It ships only
 * when it orders held-out ratings better than the judge's own score does.
 */
export interface RankRow {
  score?: number | null;
  verdict?: string | null;
  employer_class?: string | null;
  workplace_type?: string | null;
  eligibility?: Eligibility | null;
  salary_min?: number | null;
  salary_max?: number | null;
}

/** Fewer ratings than this and a fit would just memorise them. */
export const MIN_RATINGS = 30;
const FOLDS = 5;
const RIDGE = 2;
/** A model must beat the judge's order by this much (pairwise accuracy) on held-out ratings: with ~85 ratings the noise alone is about 0.03. */
const MARGIN = 0.03;

export const FEATURES = [
  'base', 'consultancy', 'recruiter', 'public', 'remote', 'hybrid_onsite', 'workplace_unknown', 'scope_wide', 'scope_narrow',
  'needs_permit', 'lang_required', 'senior_plus', 'manager', 'junior_mid', 'pay_stated',
] as const;

const VERDICTS = new Set(['no', 'weak', 'fair', 'strong']);

export function features(row: RankRow): number[] {
  const e = row.eligibility;
  const cls = row.employer_class;
  const flag = (on: unknown) => (on ? 1 : 0);
  const base = typeof row.score === 'number' ? row.score : VERDICTS.has(row.verdict ?? '') ? bandScore(row.verdict as Verdict) : 50;
  return [
    base / 100,
    flag(cls === 'consultancy'), flag(cls === 'recruiter'), flag(cls === 'public'),
    flag(row.workplace_type === 'Remote'), flag(row.workplace_type === 'Hybrid' || row.workplace_type === 'On-site'), flag(!row.workplace_type),
    flag(e?.remote_scope === 'worldwide' || e?.remote_scope === 'eu'), flag(e?.remote_scope === 'one_country' || e?.remote_scope === 'listed_countries'),
    flag(e?.requires_work_authorization && e.visa_sponsorship !== true), flag(e?.required_languages?.length),
    flag(e?.seniority === 'senior' || e?.seniority === 'staff' || e?.seniority === 'lead'), flag(e?.seniority === 'manager'), flag(e?.seniority === 'junior' || e?.seniority === 'mid'),
    flag(row.salary_min || row.salary_max),
  ];
}

export interface RankerModel {
  features: string[];
  weights: number[];
  bias: number;
  trained: number;
  /** Pairwise accuracy on held-out ratings: this model and the judge's score alone. */
  cv: { model: number; baseline: number };
  trainedAt: string;
}

/** Share of rating-ordered pairs the predictions order the same way; a tie in the prediction counts half. 0.5 when no pair differs. */
export function pairwiseAccuracy(pred: number[], y: number[]): number {
  let good = 0;
  let pairs = 0;
  for (let i = 0; i < y.length; i++) {
    for (let j = i + 1; j < y.length; j++) {
      if (y[i] === y[j]) continue;
      pairs++;
      const d = (pred[i]! - pred[j]!) * (y[i]! - y[j]!);
      good += d > 0 ? 1 : d === 0 ? 0.5 : 0;
    }
  }
  return pairs ? good / pairs : 0.5;
}

/**
 * Preferences the candidate has stated outright, as the sign a weight may have. With a few dozen ratings a
 * stray fit can contradict them (the first one liked hybrid roles); a feature whose weight lands on the
 * wrong side is dropped and the rest refitted, so the model never argues against a stated rule.
 */
const SIGN: Partial<Record<(typeof FEATURES)[number], 1 | -1>> = {
  consultancy: -1, recruiter: -1, public: -1, hybrid_onsite: -1, workplace_unknown: -1, needs_permit: -1, remote: 1, scope_wide: 1, pay_stated: 1,
};

/**
 * `fit` with the sign rules applied: the weight that breaks one worst is zeroed and the fit repeated. A zeroed
 * column has a zero right-hand side and only the ridge diagonal, so its weight comes out exactly 0. The rule is
 * "never on the wrong side", not a penalty: hybrid ends level with "unknown", below remote only through remote's weight.
 */
function fitSigned(x: number[][], y: number[]): number[] {
  const off = new Set<number>();
  for (;;) {
    const w = fit(x.map((row) => row.map((v, i) => (off.has(i) ? 0 : v))), y);
    // Only the worst offender per pass: dropping it moves the others, and a feature must not be lost to a collinear partner.
    const bad = FEATURES.map((name, i) => ({ i, wrong: -w[i]! * (SIGN[name] ?? 0) })).filter(({ i, wrong }) => !off.has(i) && wrong > 1e-9);
    if (!bad.length) return w;
    off.add(bad.reduce((a, b) => (b.wrong > a.wrong ? b : a)).i);
  }
}

/** Ridge fit by the normal equations; the bias is not penalised. Returns [weights..., bias]. */
function fit(x: number[][], y: number[]): number[] {
  const k = x[0]!.length + 1;
  const a = Array.from({ length: k }, (_, r) => Array.from({ length: k + 1 }, (_, c) => (r === c && r < k - 1 ? RIDGE : 0)));
  x.forEach((row, n) => {
    const v = [...row, 1];
    for (let r = 0; r < k; r++) {
      for (let c = 0; c < k; c++) a[r]![c]! += v[r]! * v[c]!;
      a[r]![k]! += v[r]! * y[n]!;
    }
  });
  for (let col = 0; col < k; col++) {
    let pivot = col;
    for (let r = col + 1; r < k; r++) if (Math.abs(a[r]![col]!) > Math.abs(a[pivot]![col]!)) pivot = r;
    [a[col], a[pivot]] = [a[pivot]!, a[col]!];
    for (let r = 0; r < k; r++) {
      if (r === col) continue;
      const f = a[r]![col]! / a[col]![col]!;
      for (let c = col; c <= k; c++) a[r]![c]! -= f * a[col]![c]!;
    }
  }
  return a.map((row, i) => row[k]! / row[i]!);
}

const dot = (w: number[], x: number[]) => x.reduce((sum, v, i) => sum + v * w[i]!, 0);

export function predictLevel(model: RankerModel, row: RankRow): number {
  return Math.min(3, Math.max(0, dot(model.weights, features(row)) + model.bias));
}

/** 0-100, comparable with the judge's score; null when the model does not fit this code's features (an old file) or is not finite. */
export function learnedScore(model: RankerModel, row: RankRow): number | null {
  if (model.weights?.length !== FEATURES.length || ![...model.weights, model.bias].every(Number.isFinite)) return null;
  return Math.round((predictLevel(model, row) / 3) * 100);
}

/** Stable 0..FOLDS-1 from a string, so copies of one posting never straddle train and test. */
function foldOf(key: string): number {
  let h = 2166136261;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0) % FOLDS;
}

export function trainRanker(samples: Array<{ row: RankRow; level: number; /** Copies of one posting share it (company + title). */ group?: string }>): { model: RankerModel | null; reason?: string } {
  if (samples.length < MIN_RATINGS) return { model: null, reason: `${samples.length} ratings: needs at least ${MIN_RATINGS} before it trains.` };
  const x = samples.map((s) => features(s.row));
  const y = samples.map((s) => s.level);
  // Folds by hashed group, so they are shuffled and near-copies stay together. Each fold is scored on its own
  // (a model's outputs are only comparable with its own) and the folds are averaged.
  const fold = samples.map((s, i) => foldOf(s.group ?? String(i)));
  const accuracy = { model: [] as number[], baseline: [] as number[] };
  for (let f = 0; f < FOLDS; f++) {
    const test = samples.map((_, i) => i).filter((i) => fold[i] === f);
    const train = samples.map((_, i) => i).filter((i) => fold[i] !== f);
    if (test.length < 2 || train.length < MIN_RATINGS / 2) continue;
    const w = fitSigned(train.map((i) => x[i]!), train.map((i) => y[i]!));
    accuracy.model.push(pairwiseAccuracy(test.map((i) => dot(w.slice(0, -1), x[i]!) + w[w.length - 1]!), test.map((i) => y[i]!)));
    accuracy.baseline.push(pairwiseAccuracy(test.map((i) => x[i]![0]!), test.map((i) => y[i]!)));
  }
  const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0.5);
  const cv = { model: mean(accuracy.model), baseline: mean(accuracy.baseline) };
  if (cv.model < cv.baseline + MARGIN) {
    return { model: null, reason: `The model does not beat the judge's own order on held-out ratings (${cv.model.toFixed(3)} vs ${cv.baseline.toFixed(3)}), so the judge order stays.` };
  }
  const w = fitSigned(x, y);
  if (!w.every(Number.isFinite)) return { model: null, reason: 'The fit produced non-finite weights, so no model.' };
  return { model: { features: [...FEATURES], weights: w.slice(0, -1), bias: w[w.length - 1]!, trained: samples.length, cv, trainedAt: new Date().toISOString() } };
}
