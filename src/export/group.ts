import { createHash } from 'node:crypto';
import { isThinDescription, matchesCountry, TARGET_COUNTRIES } from '../market.js';
import { stripHtml } from '../sources/html.js';

const RANK: Record<string, number> = { strong: 4, fair: 3, weak: 2, no: 1 };

interface Groupable {
  source: string;
  external_id: string;
  company: string;
  title: string;
  location: string;
  description?: string | null;
  verdict?: string | null;
  score?: number | null;
  applied_at?: string | null;
  first_seen?: string | null;
  posted_at?: string | null;
}

export interface GroupFields {
  /** Same company + normalised title + posting text; null for stubs, which are never merged. */
  group_key: string | null;
  /** The one row of its group the UI shows. Every other row stays in the file but is hidden. */
  group_lead: boolean;
  /** Lead of a group of copies only: where they are, and their `source-external_id` keys. */
  group_locations?: string[];
  group_members?: string[];
  /** Lead only: extra listings of the same posting in one place on one board, a week or more apart (0 = none). */
  repost_count?: number;
  /** Lead only: the most times any copy vanished from its board for days and came back. */
  reappeared?: number;
  /** Lead only: the earliest posted_at among the copies. */
  group_first_posted?: string | null;
}

/**
 * Deliberately not keyed on source: the same text on two boards is one posting.
 * "+", "#" and "." stay in the title so C++, C# and .NET are not C or NET.
 */
function groupKey(row: Groupable): string | null {
  if (isThinDescription(row.description)) return null;
  const title = row.title.toLowerCase().replace(/[^a-z0-9+#.]+/g, ' ').trim();
  const body = stripHtml((row.description ?? '').replace(/^Salary:[^\n]*\n+/, '')).replace(/\s+/g, ' ').toLowerCase();
  return createHash('sha1').update(`${row.company.toLowerCase().trim()}|${title}|${body}`).digest('hex').slice(0, 16);
}

const WEEK_MS = 7 * 24 * 3600 * 1000;

/**
 * A repost is the same text listed again, in the same place on the same board, at least a week after the first
 * listing. Other boards carrying the same job are not reposts, and neither are two openings posted together.
 */
function repostCount(list: Groupable[]): number {
  const buckets = new Map<string, number[]>();
  for (const r of list) {
    const at = Date.parse(r.posted_at ?? '');
    if (Number.isNaN(at)) continue;
    const key = `${r.source}|${r.location.trim().toLowerCase()}`;
    (buckets.get(key) ?? buckets.set(key, []).get(key)!).push(at);
  }
  return Math.max(0, ...[...buckets.values()].map((times) => (Math.max(...times) - Math.min(...times) >= WEEK_MS ? times.length - 1 : 0)));
}

const memberKey = (r: Groupable) => `${r.source}-${r.external_id}`;

/**
 * Applied first, then the best verdict, then a location the candidate can work from (so a
 * posting listed in Germany, Poland and the Netherlands shows the Netherlands), then the higher fit score, then the oldest
 * sighting (then id): the lead only changes when the group really changes, so a card does not
 * hop between runs.
 */
function leadOf<T extends Groupable>(members: T[]): T {
  const score = (r: T) => (r.applied_at ? 10 : 0) + (RANK[r.verdict ?? ''] ?? 0);
  const usable = (r: T) => (TARGET_COUNTRIES.some((country) => matchesCountry(r.location, country)) ? 1 : 0);
  const fit = (r: T) => r.score ?? -1;
  const first = (r: T) => r.first_seen ?? '9999';
  return members.reduce((best, r) => {
    if (score(r) !== score(best)) return score(r) > score(best) ? r : best;
    if (usable(r) !== usable(best)) return usable(r) > usable(best) ? r : best;
    if (fit(r) !== fit(best)) return fit(r) > fit(best) ? r : best;
    if (first(r) !== first(best)) return first(r) < first(best) ? r : best;
    return r.external_id < best.external_id ? r : best;
  });
}

/**
 * Mark copies of one posting that differ only by location. Nothing is removed or
 * merged: each row keeps its own verdict (a verdict can depend on the location),
 * and the UI shows the group's lead with the full location list. Group fields are
 * recomputed from scratch, so ones left on a re-read row never survive.
 */
export function groupRows<T extends Groupable>(rows: T[]): Array<T & GroupFields> {
  const keys = rows.map(groupKey);
  const members = new Map<string, T[]>();
  rows.forEach((row, i) => {
    const key = keys[i];
    if (key) (members.get(key) ?? members.set(key, []).get(key)!).push(row);
  });
  return rows.map((row, i) => {
    const { group_locations: _l, group_members: _m, repost_count: _r, group_first_posted: _f, ...clean } = row as T & Partial<GroupFields>;
    const key = keys[i] ?? null;
    if (!key) return { ...(clean as T), group_key: null, group_lead: true };
    const list = members.get(key)!;
    // Compared by identity: `rows` must not be cloned before this point.
    if (leadOf(list) !== row) return { ...(clean as T), group_key: key, group_lead: false };
    const locations = [row.location, ...list.filter((r) => r !== row).map((r) => r.location)];
    const dated = list.map((r) => r.posted_at).filter((d): d is string => Boolean(d) && !Number.isNaN(Date.parse(d!))).sort((a, b) => Date.parse(a) - Date.parse(b));
    return { ...(clean as T), group_key: key, group_lead: true, group_locations: [...new Set(locations)], group_members: list.map(memberKey), repost_count: repostCount(list), group_first_posted: dated[0] ?? null, reappeared: Math.max(0, ...list.map((r) => (r as { reappeared?: number }).reappeared ?? 0)) };
  });
}
