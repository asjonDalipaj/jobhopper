import React from 'react';
import { Search, MapPin } from 'lucide-react';
import type { FilterState } from '../types';
import type { LocationGroupOptions } from '../data/locations';

interface FilterBarProps {
  filters: FilterState;
  onChange: (filters: FilterState) => void;
  locationOptions: LocationGroupOptions[];
}

export const FilterBar: React.FC<FilterBarProps> = ({ filters, onChange, locationOptions }) => (
  <section className="mt-2" aria-label="Search jobs">
    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(180px,0.65fr)]">
      <label className="flex min-w-0 items-center gap-3 min-h-12 rounded-full border-2 border-line bg-surface-well px-5">
        <Search className="h-4 w-4 shrink-0 text-ink-soft" aria-hidden="true" />
        <span className="sr-only">Search jobs</span>
        <input
          type="search"
          value={filters.search}
          onChange={(event) => onChange({ ...filters, search: event.target.value })}
          placeholder="Role, company or keyword"
          className="w-full min-w-0 bg-transparent text-sm text-ink outline-none placeholder:text-ink-soft [&::-webkit-search-cancel-button]:appearance-none"
        />
      </label>

      <label className="flex min-w-0 items-center gap-3 min-h-12 rounded-full border-2 border-line bg-surface-well px-5">
        <MapPin className="h-4 w-4 shrink-0 text-ink-soft" aria-hidden="true" />
        <span className="sr-only">Filter by location</span>
        <select value={filters.country} onChange={(event) => onChange({ ...filters, country: event.target.value })} className="w-full min-w-0 appearance-none bg-transparent text-sm text-ink outline-none">
          <option value="">All locations</option>
          {locationOptions.map((group) => <optgroup key={group.continent} label={group.continent}>
            <option value={group.continent}>{group.continent} (all)</option>
            {group.countries.map((country) => <option key={country} value={country}>{country}</option>)}
          </optgroup>)}
        </select>
      </label>

    </div>
  </section>
);