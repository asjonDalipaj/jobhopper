import React from 'react';
import type { Verdict } from '../types';
import { cn } from '../utils';

interface VerdictBadgeProps {
  verdict?: Verdict | null;
  /** Too little posting text to judge: shown instead of "Not reviewed". */
  thin?: boolean;
  /** 0-100 fit inside the verdict's band; shown beside the label. */
  score?: number | null;
  className?: string;
}

export const VerdictBadge: React.FC<VerdictBadgeProps> = ({ verdict, thin, score, className }) => {
  if (!verdict) {
    return (
      <span
        title={thin ? 'The posting has too little text to judge fit. It may fill in on a later scan.' : undefined}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full bg-surface-well px-3 py-1 text-xs font-bold text-ink-soft',
          className
        )}
      >
        <span className="h-1.5 w-1.5 rounded-full bg-ink-faint" />
        {thin ? 'Short description' : 'Not reviewed'}
      </span>
    );
  }

  const faces: Record<Verdict, { label: string; bg: string; text: string }> = {
    strong: { label: 'Strong', bg: 'bg-mint', text: 'text-ink-fixed' },
    fair: { label: 'Fair', bg: 'bg-sun', text: 'text-ink-fixed' },
    weak: { label: 'Weak', bg: 'bg-lilac', text: 'text-ink-fixed' },
    no: { label: 'Pass', bg: 'bg-surface-well', text: 'text-ink-soft' },
  };
  const face = faces[verdict] || faces.weak;

  return (
    <span className={cn('inline-flex items-center rounded-full px-3 py-1 text-xs font-extrabold', face.bg, face.text, className)}>
      {face.label}
      {typeof score === 'number' && <span className="sr-only"> fit score {score}</span>}
    </span>
  );
};
