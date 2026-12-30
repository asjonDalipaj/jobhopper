/**
 * What to read of each Workday board this scan. Workday limits requests per address and per server group (wd1, wd3,
 * wd5...), so reading every board whole on every scan spends the allowance on postings we already have. Instead a
 * scan reads the newest postings of every board, and a few boards in full (which is what notices a job still open).
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getPaths } from '../storage/paths.js';
import { JUDGE_MAX_AGE_DAYS } from '../market.js';
import type { CompanyEntry } from './companies.js';

const DAY_MS = 86_400_000;
/** Eight scans a day times this covers the 63 boards about once a day. */
export const FULL_PER_SCAN = 8;

export interface ReadPlan {
  full: boolean;
  /** How far back a quick read looks: past the last good read, with a day of overlap. */
  sinceDays: number;
  lastRead: number;
}

/** `tried` is the last full read attempted, so a board that keeps failing does not hold a full slot on every scan. */
type Reads = Record<string, { read: number; full: number; tried: number }>;

export interface ReadOutcome {
  token: string;
  full: boolean;
  /** No request failed. */
  complete: boolean;
}

/** Its own file, not aggregator-state.json: CI carries this one between runs, and must not carry another address's blocks. */
const readsFile = () => join(getPaths().root, 'workday-reads.json');

function load(): Reads {
  try {
    if (!existsSync(readsFile())) return {};
    const parsed = JSON.parse(readFileSync(readsFile(), 'utf8')) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Reads) : {};
  } catch {
    return {}; // unreadable: look back the whole window again
  }
}

export function planReads(tokens: string[], now = Date.now()): Map<string, ReadPlan> {
  const reads = load();
  const lastFull = (token: string) => reads[token]?.full ?? 0;
  const lastTried = (token: string) => reads[token]?.tried ?? 0;
  const full = new Set(
    tokens
      .filter((token) => now - lastFull(token) >= DAY_MS)
      .sort((a, b) => lastTried(a) - lastTried(b))
      .slice(0, FULL_PER_SCAN),
  );
  return new Map(
    tokens.map((token) => {
      const lastRead = reads[token]?.read ?? 0;
      const sinceDays = Math.min(JUDGE_MAX_AGE_DAYS, Math.ceil((now - lastRead) / DAY_MS) + 1);
      return [token, { full: full.has(token), sinceDays, lastRead }];
    }),
  );
}

/** Record how this scan's reads went. Only a complete one moves the look-back window. */
export function markReads(done: ReadOutcome[], now = Date.now()): void {
  if (!done.length) return;
  const reads = load();
  for (const { token, full, complete } of done) {
    const was = reads[token] ?? { read: 0, full: 0, tried: 0 };
    reads[token] = { read: complete ? now : was.read, full: full && complete ? now : was.full, tried: full ? now : was.tried };
  }
  const tmp = `${readsFile()}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(reads)}\n`, 'utf8');
  renameSync(tmp, readsFile());
}

/** Workday boards in the order they should spend the allowance: quick reads first, longest unread first. Others keep their place. */
export function orderByPlan(companies: CompanyEntry[], plan: Map<string, ReadPlan>): CompanyEntry[] {
  const planned = companies
    .filter((c) => c.ats === 'workday')
    .sort((a, b) => {
      const [x, y] = [plan.get(a.token), plan.get(b.token)];
      return Number(x?.full ?? true) - Number(y?.full ?? true) || (x?.lastRead ?? 0) - (y?.lastRead ?? 0);
    });
  return companies.map((c) => (c.ats === 'workday' ? planned.shift()! : c));
}
