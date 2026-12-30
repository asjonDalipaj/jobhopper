/** Tiny persistent throttle so paid/lifetime aggregator quotas survive restarts. */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getPaths } from '../storage/paths.js';

type State = Record<string, number>;

function stateFile(): string {
  return join(getPaths().root, 'aggregator-state.json');
}

export function readState<T extends object = State>(file = stateFile()): Partial<T> {
  try {
    if (!existsSync(file)) return {};
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Partial<T>) : {};
  } catch {
    return {};
  }
}

/** Write via a temp file so a reader (the watcher, a manual scan, CI) never sees a half-written file. */
export function writeState(state: object, file = stateFile()): void {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(state)}\n`, 'utf8');
  renameSync(tmp, file);
}

/** True when `name` has not run within `minIntervalMs`. */
export function aggregatorDue(name: string, minIntervalMs: number, now = Date.now()): boolean {
  if (minIntervalMs <= 0) return true;
  const last = readState()[name] ?? 0;
  return now - last >= minIntervalMs;
}

/** Record a successful fetch for `name`. */
export function markAggregator(name: string, now = Date.now()): void {
  const state = readState();
  state[name] = now;
  writeState(state);
}

/** When a host that answered 429 may be asked again (ms since epoch); 0 when it is not blocked. */
export function blockedUntil(kind: string, now = Date.now()): number {
  const until = readState()[`blocked:${kind}`] ?? 0;
  return until > now ? until : 0;
}

/** Remember that `kind` answered 429, so later scans (and the watcher's next cycles) leave it alone until `untilMs`. */
export function markBlocked(kind: string, untilMs: number): void {
  const state = readState();
  state[`blocked:${kind}`] = Math.max(untilMs, state[`blocked:${kind}`] ?? 0);
  writeState(state);
}
