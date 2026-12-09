import { TARGET_COUNTRIES, matchesCountry } from './market.js';
import { parseEligibility } from './eligibility.js';

/**
 * The deterministic part of "can the candidate take this job", read from the extracted
 * eligibility instead of prose. Only what is certain rejects; everything softer
 * (languages, work authorisation, stated level) is handed to the judge as a fact.
 */
export interface Reachability {
  /** Why the job is certainly out of reach; null when it is not. */
  reason: string | null;
  /** Posting facts worth stating to the judge verbatim. */
  facts: string[];
}

interface ReachableInput {
  location?: string | null;
  workplaceType?: string | null;
  /** Extracted locations and eligibility: objects from a snapshot row, JSON strings from a DB row. */
  locations?: unknown;
  normalized_locations?: unknown;
  eligibility?: unknown;
}

/** Countries a remote role can be restricted to that the candidate cannot work from. A name missing here never rejects. */
const FOREIGN_COUNTRIES = [
  'united kingdom', 'uk', 'great britain', 'england', 'scotland', 'wales', 'northern ireland', 'ireland', 'republic of ireland',
  'united states', 'usa', 'us', 'canada', 'mexico', 'brazil', 'argentina', 'colombia', 'chile',
  'germany', 'france', 'poland', 'portugal', 'sweden', 'norway', 'denmark', 'finland', 'belgium', 'austria', 'switzerland',
  'czech republic', 'czechia', 'slovakia', 'hungary', 'romania', 'bulgaria', 'greece', 'croatia', 'serbia', 'lithuania', 'latvia', 'estonia',
  'india', 'china', 'japan', 'singapore', 'australia', 'new zealand', 'south africa', 'turkey', 'israel', 'united arab emirates', 'uae',
];

/** JSON strings (DB columns) and parsed values (snapshot rows) read alike; junk reads as nothing. */
const json = (raw: unknown): unknown => {
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
};

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });

/** The country at the end of "City, Region, Country", lower-cased. */
const countryOf = (place: string): string => place.split(',').pop()!.trim().toLowerCase();

export function reachable(input: ReachableInput): Reachability {
  const raw = json(input.eligibility);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { reason: null, facts: [] };
  const e = parseEligibility(raw);

  const facts: string[] = [];
  if (e.required_languages.length) facts.push(`Requires ${e.required_languages.map((l) => languageNames.of(l) ?? l).join(', ')}`);
  if (e.requires_work_authorization) facts.push('States that existing work authorisation is required');
  if (e.seniority) facts.push(`States the level: ${e.seniority}`);

  // Remote restricted to a few countries: certain only when the posting is remote and EVERY extracted
  // place is a known foreign country. An unknown or regional entry ("Europe", "Leiden") never rejects.
  const remote = /\bremote\b/i.test(`${input.location ?? ''} ${input.workplaceType ?? ''}`);
  if (remote && (e.remote_scope === 'one_country' || e.remote_scope === 'listed_countries')) {
    const raws = [json(input.locations), json(input.normalized_locations)];
    const places = raws.flatMap((l) => (Array.isArray(l) ? l.filter((p): p is string => typeof p === 'string') : []));
    const here = [...places, input.location ?? ''].some((p) => TARGET_COUNTRIES.some((c) => matchesCountry(p, c)));
    if (places.length && !here && places.every((p) => FOREIGN_COUNTRIES.includes(countryOf(p)))) {
      return { reason: `Remote only from ${places.slice(0, 4).join(', ')}, none of which the candidate can work from`, facts };
    }
  }
  return { reason: null, facts };
}
