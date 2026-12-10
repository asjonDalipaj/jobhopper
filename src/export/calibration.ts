import { isJudgeable } from '../market.js';

/**
 * The calibration set: jobs the owner rates by hand, blind, so the judge's verdicts can be
 * measured against someone who knows what they want. Every applied job (the strongest
 * signal there is) plus a seeded sample from each verdict bucket.
 */
export interface CalibrationRow {
  source: string;
  external_id: string;
  company: string;
  title: string;
  location: string;
  url?: string | null;
  description: string;
  posted_at?: string | null;
  workplace_type?: string | null;
  verdict?: string | null;
  reasoning?: string | null;
  applied_at?: string | null;
  group_lead?: boolean;
}

export type Bucket = 'strong' | 'fair' | 'weak' | 'no';
export interface CalibrationOptions {
  applied: number;
  perBucket: Record<Bucket, number>;
  seed?: number;
  /** `source:external_id` of jobs rated in an earlier batch: a fresh batch is a fair test only if it is new. */
  exclude?: ReadonlySet<string>;
}

/** Small seeded generator (mulberry32): the same data and seed always give the same set. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function buildCalibrationSet<T extends CalibrationRow>(rows: T[], options: CalibrationOptions): T[] {
  const rand = seeded(options.seed ?? 1);
  // Only postings with enough text to rate, one card per posting, from the employer's own board.
  const eligible = rows.filter((r) => r.group_lead !== false && isJudgeable(r) && !options.exclude?.has(`${r.source}:${r.external_id}`));
  const applied = shuffled(eligible.filter((r) => r.applied_at), rand).slice(0, options.applied);
  const picked = [...applied];
  for (const bucket of Object.keys(options.perBucket) as Bucket[]) {
    const pool = eligible.filter((r) => !r.applied_at && r.verdict === bucket);
    picked.push(...shuffled(pool, rand).slice(0, options.perBucket[bucket]));
  }
  // Mixed order, so the page does not hint at the bucket.
  return shuffled(picked, rand);
}

const esc = (s: string | null | undefined) =>
  (s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const RATINGS: Array<[string, string]> = [['strong', 'Strong'], ['fair', 'Fair'], ['weak', 'Weak'], ['no', 'No']];

/** A self-contained page to rate the set. It carries no verdict or reasoning, so the ratings stay blind. */
export function renderRatingPage(items: CalibrationRow[]): string {
  const cards = items.map((r, i) => {
    const id = `${r.source}:${r.external_id}`;
    const text = r.description.trim();
    return `<article data-job="${esc(id)}">
  <h2>${i + 1}. ${esc(r.title)}</h2>
  <p class="meta">${esc(r.company)} · ${esc(r.location)}${r.workplace_type ? ` · ${esc(r.workplace_type)}` : ''}${r.url ? ` · <a href="${esc(r.url)}" target="_blank" rel="noopener">open posting</a>` : ''}</p>
  <details><summary>${esc(text.slice(0, 280))}…</summary><p class="desc">${esc(text.slice(0, 4000))}</p></details>
  <div class="rate">${RATINGS.map(([v, label]) => `<label><input type="radio" name="r${i}" value="${v}"><span>${label}</span></label>`).join('')}</div>
  <input class="note" type="text" placeholder="Why? (optional)">
</article>`;
  });
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Rate ${items.length} jobs</title>
<style>
body{font:15px/1.5 system-ui,sans-serif;max-width:760px;margin:0 auto;padding:16px;background:#faf9f6;color:#1c1b19}
header{position:sticky;top:0;background:#faf9f6;padding:10px 0;border-bottom:1px solid #ddd;z-index:1}
article{background:#fff;border:1px solid #e4e1da;border-radius:12px;padding:14px 16px;margin:14px 0}
h2{font-size:17px;margin:0 0 4px}.meta{color:#666;margin:0 0 8px}.desc{white-space:pre-wrap}
summary{cursor:pointer;color:#444}.rate{display:flex;gap:8px;margin:10px 0}
.rate label{flex:1}.rate input{position:absolute;opacity:0}
.rate span{display:block;text-align:center;padding:8px;border:1px solid #ccc;border-radius:8px;cursor:pointer;background:#fff}
.rate input:checked+span{background:#1c1b19;color:#fff;border-color:#1c1b19}
.note{width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid #ddd;border-radius:8px}
button{padding:8px 14px;border-radius:8px;border:0;background:#f5a623;font-weight:600;cursor:pointer}
</style></head><body>
<header><strong>Rate each job for you, not for a model.</strong> Strong = apply today · Fair = worth a look · Weak = probably not · No = would not apply.
<div><span id="done">0</span> / ${items.length} rated <button id="save">Download ratings.json</button></div></header>
${cards.join('\n')}
<script>
const KEY='jobhopper.calibration.v1', cards=[...document.querySelectorAll('article')];
const saved=JSON.parse(localStorage.getItem(KEY)||'{}');
const read=()=>Object.fromEntries(cards.map(c=>{const r=c.querySelector('input[type=radio]:checked');return[c.dataset.job,{rating:r?r.value:null,note:c.querySelector('.note').value}]}));
cards.forEach(c=>{const s=saved[c.dataset.job];if(!s)return;if(s.rating){const r=c.querySelector('input[value="'+s.rating+'"]');if(r)r.checked=true}c.querySelector('.note').value=s.note||''});
const update=()=>{const all=read();localStorage.setItem(KEY,JSON.stringify(all));document.getElementById('done').textContent=Object.values(all).filter(v=>v.rating).length};
document.addEventListener('input',update);update();
document.getElementById('save').onclick=()=>{const all=read();const out=Object.entries(all).map(([job,v])=>({job,...v}));const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(out,null,2)],{type:'application/json'}));a.download='ratings.json';a.click()};
</script></body></html>`;
}

const LEVEL: Record<string, number> = { no: 0, weak: 1, fair: 2, strong: 3 };

export interface VerdictPair {
  job: string;
  /** The owner's hand rating. */
  rating: string | null;
  /** The judge's verdict. */
  verdict: string | null;
  /** The judge's 0-100 fit. */
  score?: number | null;
}

export interface CalibrationScore {
  n: number;
  /** Share of jobs where judge and owner chose the same bucket. */
  exact: number;
  /** Share within one bucket of each other. */
  withinOne: number;
  /** Mean of (judge − owner) in buckets: positive = the judge is too generous. */
  bias: number;
  /** rating -> verdict -> count. */
  confusion: Record<string, Record<string, number>>;
  /** Per verdict: how widely the judge spreads its 0-100 scores (a score that never moves ranks nothing). */
  spread: Record<string, { n: number; min: number; median: number; max: number }>;
  /** The biggest disagreements, worst first. */
  worst: Array<{ job: string; rating: string; verdict: string; error: number }>;
}

/** Judge verdicts against the owner's ratings: the small eval every prompt or model change must pass. */
export function scoreVerdicts(pairs: VerdictPair[]): CalibrationScore {
  const scored = pairs.filter((p): p is { job: string; rating: string; verdict: string; score?: number | null } => p.rating !== null && p.verdict !== null && p.rating in LEVEL && p.verdict in LEVEL);
  const errors = scored.map((p) => ({ ...p, error: LEVEL[p.verdict]! - LEVEL[p.rating]! }));
  const n = scored.length;
  const confusion: CalibrationScore['confusion'] = {};
  for (const p of scored) {
    confusion[p.rating] ??= {};
    confusion[p.rating]![p.verdict] = (confusion[p.rating]![p.verdict] ?? 0) + 1;
  }
  const spread: CalibrationScore['spread'] = {};
  for (const verdict of Object.keys(LEVEL)) {
    const values = scored.filter((p) => p.verdict === verdict && typeof p.score === 'number').map((p) => p.score as number).sort((a, b) => a - b);
    if (values.length) spread[verdict] = { n: values.length, min: values[0]!, median: values[Math.floor(values.length / 2)]!, max: values[values.length - 1]! };
  }
  return {
    n,
    spread,
    exact: n ? errors.filter((e) => e.error === 0).length / n : 0,
    withinOne: n ? errors.filter((e) => Math.abs(e.error) <= 1).length / n : 0,
    bias: n ? errors.reduce((sum, e) => sum + e.error, 0) / n : 0,
    confusion,
    worst: errors.filter((e) => e.error !== 0).sort((a, b) => Math.abs(b.error) - Math.abs(a.error)).slice(0, 10),
  };
}

export interface ImportedRating {
  job: string;
  rating: string;
  note?: string;
  /** When it was given (ISO). Ratings without one count as oldest. */
  at?: string;
}

/**
 * Turn ratings given inside the app into the folder `calibrate-score` reads: the snapshot rows they
 * name (so the judge can be run on them again) and one clean rating per job, the last one given.
 * Unknown jobs and ratings outside the four levels are counted, not kept.
 */
export function importRatings<T extends CalibrationRow>(rows: T[], given: ImportedRating[]): { set: T[]; ratings: Array<{ job: string; rating: string; note: string; at?: string }>; skipped: number } {
  const byKey = new Map(rows.map((r) => [`${r.source}:${r.external_id}`, r]));
  const latest = new Map<string, { job: string; rating: string; note: string; at?: string }>();
  let skipped = 0;
  // Oldest first, so the newest answer wins whatever order the files were merged in; a stable sort keeps file order among equals.
  const ordered = (Array.isArray(given) ? given : []).map((r, i) => ({ r, i })).sort((a, b) => (Date.parse(String(a.r?.at ?? '')) || 0) - (Date.parse(String(b.r?.at ?? '')) || 0) || a.i - b.i).map(({ r }) => r);
  for (const r of ordered) {
    if (typeof r?.job !== 'string' || !byKey.has(r.job) || typeof r.rating !== 'string' || !Object.hasOwn(LEVEL, r.rating)) {
      skipped++;
      continue;
    }
    latest.set(r.job, { job: r.job, rating: r.rating, note: typeof r.note === 'string' ? r.note : '', ...(typeof r.at === 'string' ? { at: r.at } : {}) });
  }
  return { set: [...latest.keys()].map((key) => byKey.get(key)!), ratings: [...latest.values()], skipped };
}
