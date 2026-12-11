import { useState } from 'react';
import { Hopper } from './Hopper';
import { CountUp } from './CountUp';
import { pickPeeks } from '../utils/peeks';
import { stickerUrl } from '../utils/stickerUrl';

interface Props {
  shown: number;
  total: number;
  filtered: boolean;
  strong: number;
}

export function Hero({ shown, total, filtered, strong }: Props) {
  const [peeks] = useState(() => pickPeeks());

  return (
    <section className="relative pt-5 text-center sm:pt-6" aria-labelledby="hero-title">
      {peeks.map((peek) => (
        <img
          key={peek.side}
          src={stickerUrl(peek.pose)}
          alt=""
          aria-hidden="true"
          loading="lazy"
          decoding="async"
          className="pointer-events-none absolute z-[2] hidden min-[960px]:block"
          style={{ width: peek.width, [peek.side]: peek.offset, top: peek.top, transform: `rotate(${peek.rotate}deg)` }}
        />
      ))}
      <h1 id="hero-title" className="mx-auto max-w-[15ch] font-display text-[clamp(38px,6vw,76px)] font-extrabold leading-[0.95] tracking-[-0.035em] text-balance">
        Your best matches, <mark className="rounded-[0.22em] bg-sun px-[0.12em] text-ink-fixed [box-decoration-break:clone]">first.</mark>
      </h1>
      <p className="mx-auto mt-4 hidden max-w-[46ch] text-lg text-ink-soft sm:block">
        Ranked by how well each role fits you. Mark one applied and we throw a little confetti.
      </p>
      <p className="mt-3 flex flex-wrap items-center justify-center gap-2 text-sm font-bold">
        <span className="rounded-full bg-surface-well px-3 py-1"><span className="tabular-nums"><CountUp value={shown} /></span> {filtered ? `of ${total} roles` : 'roles found'}</span>
        <span className="rounded-full bg-mint px-3 py-1 text-ink-fixed"><span className="tabular-nums"><CountUp value={strong} /></span> strong matches</span>
      </p>
      <Hopper />
    </section>
  );
}
