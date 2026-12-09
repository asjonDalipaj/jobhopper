export const REMOTE_SCOPES = ['worldwide', 'eu', 'listed_countries', 'one_country'] as const;
export const SENIORITIES = ['junior', 'mid', 'senior', 'staff', 'lead', 'manager'] as const;

/** Who may take a job, as its posting states it (null / [] = the posting does not say). Snake_case end to end: model JSON, DB column, snapshot. */
export interface Eligibility {
  /** Where a remote worker may live: anywhere, inside the EU, in a listed set of countries, or in one country. */
  remote_scope: (typeof REMOTE_SCOPES)[number] | null;
  requires_work_authorization: boolean | null;
  visa_sponsorship: boolean | null;
  /** ISO 639-1 codes of languages other than English the posting requires. */
  required_languages: string[];
  seniority: (typeof SENIORITIES)[number] | null;
}

/** The model's eligibility block, clamped: anything outside the allowed values is an unknown, never a guess. */
export function parseEligibility(raw: unknown): Eligibility {
  const e = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const pick = <T extends string>(allowed: readonly T[], value: unknown): T | null => (typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : null);
  // Filter before capping, and bound the input: the model's array is untrusted.
  const languages = (Array.isArray(e.required_languages) ? e.required_languages.slice(0, 50) : [])
    .map((l) => (typeof l === 'string' ? l.trim().toLowerCase() : ''))
    .filter((l) => /^[a-z]{2}$/.test(l) && l !== 'en');
  return {
    remote_scope: pick(REMOTE_SCOPES, e.remote_scope),
    requires_work_authorization: typeof e.requires_work_authorization === 'boolean' ? e.requires_work_authorization : null,
    visa_sponsorship: typeof e.visa_sponsorship === 'boolean' ? e.visa_sponsorship : null,
    required_languages: [...new Set(languages)].slice(0, 10),
    seniority: pick(SENIORITIES, e.seniority),
  };
}
