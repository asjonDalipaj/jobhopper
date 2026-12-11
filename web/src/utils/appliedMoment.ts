import type { Options } from 'canvas-confetti';
import { MOODS, hashString } from './stickers.ts';

/** Every timing of the "I applied" moment, in one place so it can be tuned by eye. */
export const MOMENT = {
  /** The pink wash spreading over the card top, from the button. */
  washMs: 600,
  /** The card's springy lift and wiggle. */
  wiggleMs: 700,
  /** The celebrating sticker's hop. */
  hopMs: 900,
  /** How long the card stays in party mode (the sticker leaves after this). */
  totalMs: 2800,
  waves: 3,
  waveGapMs: 400,
  /** A mark older than this is not "just now" (a snapshot syncing later must not replay it). */
  freshMs: 5000,
} as const;

/** Soft confetti colours: the pastel palette without the dark ink. */
export const PASTEL = ['#ffd23f', '#ff9ec4', '#8de3c0', '#9ad7ff', '#c9b8ff', '#ffb88f', '#a9e7ef', '#d6ef9b'] as const;

const PARTICLES = [34, 26, 18];

/** One wave: slow, high gravity-light drift from the card's centre, a little smaller each time. */
export function waveOptions(wave: number, origin: { x: number; y: number }): Options {
  return {
    particleCount: PARTICLES[Math.min(wave, PARTICLES.length - 1)],
    spread: 70 + wave * 12,
    startVelocity: 22,
    gravity: 0.45,
    decay: 0.93,
    ticks: 320,
    scalar: 0.95,
    origin,
    colors: [...PASTEL],
    disableForReducedMotion: true,
  };
}

/** The celebrating pose a card shows during the moment: stable per job. */
export function celebrationPose(key: string): number {
  const pool = MOODS.applied;
  return pool[hashString(key) % pool.length];
}

export function isFreshMark(appliedAt: string | null | undefined, now: number = Date.now()): boolean {
  const at = appliedAt ? Date.parse(appliedAt) : Number.NaN;
  return Number.isFinite(at) && now - at >= -1000 && now - at < MOMENT.freshMs;
}

/** Fires the three waves; returns a function that cancels the ones not yet fired. */
export function celebrate(origin: { x: number; y: number }): () => void {
  let cancelled = false;
  const timers: number[] = [];
  void import('canvas-confetti').then(({ default: confetti }) => {
    if (cancelled) return;
    const hearts = confetti.shapeFromPath({ path: 'M0 -4 C-4 -12 -14 -6 0 8 C14 -6 4 -12 0 -4 Z' });
    for (let wave = 0; wave < MOMENT.waves; wave++) {
      timers.push(window.setTimeout(() => {
        const options = waveOptions(wave, origin);
        void confetti({ ...options, shapes: ['circle', 'square'] });
        // A few hearts drift along with the first two waves.
        if (wave < 2) void confetti({ ...options, particleCount: 4, shapes: [hearts], scalar: 1.2, flat: true });
      }, wave * MOMENT.waveGapMs));
    }
  });
  return () => {
    cancelled = true;
    timers.forEach((timer) => window.clearTimeout(timer));
  };
}
