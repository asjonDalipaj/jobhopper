/**
 * Where do the useful jobs come from? A board is worth scanning when it yields strong or fair roles;
 * the rejected ledger counts as judged-and-useless, so a board that mostly returns rejections shows a low yield.
 */
interface Judged {
  source: string;
  company: string;
  verdict?: string | null;
  /** False on the other copies of a posting listed in several places: only the lead counts. */
  group_lead?: boolean;
  external_id?: string;
}

export interface RoiRow {
  name: string;
  judged: number;
  useful: number;
  strong: number;
  yield: number;
}

function tally(rows: Judged[], key: (r: Judged) => string): RoiRow[] {
  const by = new Map<string, RoiRow>();
  for (const r of rows) {
    if (!r.verdict || r.group_lead === false) continue;
    const row = by.get(key(r)) ?? { name: key(r), judged: 0, useful: 0, strong: 0, yield: 0 };
    row.judged += 1;
    if (r.verdict === 'strong' || r.verdict === 'fair') row.useful += 1;
    if (r.verdict === 'strong') row.strong += 1;
    by.set(row.name, row);
  }
  for (const row of by.values()) row.yield = row.useful / row.judged;
  return [...by.values()].sort((a, b) => b.yield - a.yield || b.judged - a.judged || a.name.localeCompare(b.name));
}

export function boardRoi(
  shown: Judged[],
  ledger: Array<Pick<Judged, 'source' | 'company'>>,
  options: { minJudged?: number } = {},
): { bySource: RoiRow[]; byCompany: RoiRow[]; silent: RoiRow[] } {
  // A posting can be in both (after a re-judge or a revive): the snapshot's verdict is the current one.
  const listed = new Set(shown.map((r) => `${r.source}:${r.external_id}`));
  const all = [...shown, ...ledger.filter((e) => !listed.has(`${e.source}:${(e as Judged).external_id}`)).map((e) => ({ ...e, verdict: 'no' }))];
  const byCompany = tally(all, (r) => r.company);
  const min = options.minJudged ?? 10;
  return { bySource: tally(all, (r) => r.source), byCompany, silent: byCompany.filter((r) => r.useful === 0 && r.judged >= min) };
}
