export type Verdict = 'no' | 'weak' | 'fair' | 'strong';

export interface Job {
  id: number;
  external_id: string;
  source: string;
  company: string;
  title: string;
  location: string;
  workplace_type: string | null;
  employment_type: string | null;
  url: string;
  description: string;
  posted_at: string | null;
  created_at?: string;
  tags?: string | null;
  verdict?: Verdict | null;
  reasoning?: string | null;
  /** Too little posting text to judge fit: no verdict until the board returns more. */
  thin_description?: boolean;
  /** Copies of one posting in other locations: only the lead is shown, with the list. */
  group_lead?: boolean;
  /** Company logo file under /logos (downloaded at export time), or null for the letter badge. */
  logo?: string | null;
  /** 0-100 fit inside the verdict's band: ranks jobs within a bucket. */
  score?: number | null;
  /** Employer class, decided once per company: product, consultancy, recruiter, public or other. */
  employer_class?: 'product' | 'consultancy' | 'recruiter' | 'public' | 'other' | null;
  group_locations?: string[];
  /** `source-external_id` of every copy, so an applied copy still marks the lead. */
  group_members?: string[];
  /** ISO date the user applied, synced from the local DB snapshot. */
  applied_at?: string | null;
  /** ISO date the row first appeared in a snapshot (cross-run, scan-to-scan). */
  first_seen?: string | null;
  /** ISO date a board last returned this row (liveness; unjudged rows age out after 7 days). */
  last_seen?: string | null;
  /** Extracted fields (absent until the row has been enriched). */
  category?: string | null;
  locations?: string[] | null;
  skills?: string[] | null;
  experience_min_years?: number | null;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string | null;
  salary_frequency?: string | null;
  /** ISO 639-1 code of the posting's language. */
  language?: string | null;
  /** Internal (direct employer) or External (recruiter/staffing agency). */
  employer_type?: string | null;
  /** Who may take the job, from the posting (remote scope, work authorisation, languages, seniority). */
  eligibility?: {
    remote_scope: 'worldwide' | 'eu' | 'listed_countries' | 'one_country' | null;
    requires_work_authorization: boolean | null;
    visa_sponsorship: boolean | null;
    required_languages: string[];
    seniority: 'junior' | 'mid' | 'senior' | 'staff' | 'lead' | 'manager' | null;
  } | null;
  extraction_model?: string | null;
  /** Lead of a group of copies: times the same posting was listed again in one place, and when it first appeared. */
  repost_count?: number;
  reappeared?: number;
  group_first_posted?: string | null;
  /** 0-100 from the private learned re-ranker; absent when no model was trained. */
  learned?: number | null;
}

export interface FilterState {
  search: string;
  verdict: 'all' | 'relevant' | 'strong' | 'fair' | 'weak' | 'no' | 'unjudged';
  /** A continent ("Europe") or country ("Netherlands") to filter by. */
  country: string;
  /** YYYY-MM-DD lower bound for the posting date (inclusive). */
  dateFrom: string;
  /** YYYY-MM-DD upper bound for the posting date (inclusive). */
  dateTo: string;
  remoteOnly: boolean;
  /** Show only rows first seen within the last 3 days. */
  newOnly: boolean;
  /** Filter by the user's applied flag (localStorage merged with snapshot). */
  applied: 'all' | 'applied' | 'not';
  /** Only product companies (the per-company class; falls back to the posting's employer_type before a company is classified). */
  directOnly: boolean;
  /** Only postings that state pay. */
  payOnly: boolean;
  /** Max stated years of experience ('' = any); unknown years are kept. */
  maxYears: string;
  /** 'newest' = by posting date; 'score' = best fit first. */
  sort: 'newest' | 'score' | 'learned';
}
