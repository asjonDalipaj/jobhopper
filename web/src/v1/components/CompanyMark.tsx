import React, { useState } from 'react';

interface CompanyMarkProps {
  company: string;
  /** File under /logos, downloaded at export time; absent when no logo could be verified. */
  logo?: string | null;
}

/** The company's logo, or its first letter when there is none (or the file fails to load). */
export const CompanyMark: React.FC<CompanyMarkProps> = ({ company, logo }) => {
  const [failed, setFailed] = useState(false);
  if (logo && !failed) {
    return <img src={`${import.meta.env.BASE_URL}logos/${logo}`} alt="" width={28} height={28} loading="lazy" className="h-7 w-7 rounded-md object-contain" onError={() => setFailed(true)} />;
  }
  return <span className="text-lg font-semibold">{company.trim().charAt(0).toUpperCase() || '?'}</span>;
};
