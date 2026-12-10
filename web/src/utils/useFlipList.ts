import { useLayoutEffect, type RefObject } from 'react';

type Gsap = typeof import('gsap').gsap;
type FlipPlugin = typeof import('gsap/Flip').Flip;
type FlipState = ReturnType<FlipPlugin['getState']>;

/** Cards this far outside the viewport still animate, so a short scroll never shows a card popping in. */
const VIEW_MARGIN = 160;
const CARD = 'article[data-flip-id]';

interface Memo { mode: string | null; shown: string | null; before: FlipState | null; beforeFor: string | null; ready: { gsap: Gsap; Flip: FlipPlugin } | null; leaving: HTMLElement[] }

/** One animated list per page, so its bookkeeping lives at module level: it is written while rendering, which refs and state forbid. */
const memo: Memo = { mode: null, shown: null, before: null, beforeFor: null, ready: null, leaving: [] };

let engine: Promise<{ gsap: Gsap; Flip: FlipPlugin }> | undefined;
/** GSAP and its Flip plugin load on first use, so the first paint does not pay for them. */
function loadEngine() {
  engine ??= Promise.all([import('gsap'), import('gsap/Flip')]).then(([g, f]) => {
    g.gsap.registerPlugin(f.Flip);
    return { gsap: g.gsap, Flip: f.Flip };
  });
  engine.catch(() => { engine = undefined; }); // a failed chunk load is retried on the next visit; the list just does not animate
  return engine;
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function cardsInView(root: HTMLElement): HTMLElement[] {
  const limit = window.innerHeight + VIEW_MARGIN;
  return [...root.querySelectorAll<HTMLElement>(CARD)].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.bottom > -VIEW_MARGIN && r.top < limit;
  });
}

/** A static copy of a card, pinned over its current spot on the page. */
function ghostOf(card: HTMLElement): HTMLElement {
  const r = card.getBoundingClientRect();
  const ghost = card.cloneNode(true) as HTMLElement;
  ghost.inert = true;
  ghost.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
  Object.assign(ghost.style, { position: 'absolute', top: `${r.top + window.scrollY}px`, left: `${r.left + window.scrollX}px`, width: `${r.width}px`, height: `${r.height}px`, margin: '0', zIndex: '20' });
  return ghost;
}

/** Read the old list off the page before React replaces it. Needs the engine loaded and motion allowed, else the change just happens. */
function captureOldList(root: HTMLElement, nextKeys: Set<string>, signature: string): void {
  memo.before = null;
  memo.beforeFor = signature; // a snapshot from a render React discarded must never animate a later, different list
  memo.leaving = [];
  if (!memo.ready || reducedMotion()) return;
  const old = cardsInView(root);
  // A change mid-flight: settle the cards first, so their rects are real and the copies are not twice transformed.
  memo.ready.Flip.killFlipsOf(old, true);
  memo.ready.gsap.set(old, { clearProps: 'transform,opacity' });
  memo.before = memo.ready.Flip.getState(old);
  // A card that leaves is unmounted, so a copy of it stays behind to fade out.
  memo.leaving = old.filter((el) => !nextKeys.has(el.dataset.flipId ?? '')).map(ghostOf);
}

/**
 * Animate the cards in view when the list's order or membership changes (a filter or a sort):
 * the ones that stay slide to their new place, the new ones grow in. Cards out of view just move.
 * The old positions are read while rendering, which is when the DOM still shows the old list.
 */
export function useFlipList(root: RefObject<HTMLElement | null>, keys: string[], mode: string): void {
  const signature = keys.join('|');

  if (memo.shown !== null && memo.shown !== signature && root.current) captureOldList(root.current, new Set(keys), signature);

  useLayoutEffect(() => {
    void loadEngine().then((loaded) => { memo.ready = loaded; });
  }, []);

  useLayoutEffect(() => {
    const state = memo.beforeFor === signature ? memo.before : null;
    memo.before = null;
    memo.shown = signature;
    const shuffle = memo.mode !== null && memo.mode !== mode;
    memo.mode = mode;
    const ghosts = memo.leaving;
    memo.leaving = [];
    if (!state || !memo.ready || !root.current) return;
    const { gsap, Flip } = memo.ready;
    ghosts.forEach((g) => document.body.append(g));
    gsap.to(ghosts, { opacity: 0, scale: 0.5, rotation: (i: number) => (i % 2 ? 12 : -12), y: 60, duration: 0.32, ease: 'power2.in', stagger: 0.02, onComplete: () => ghosts.forEach((g) => g.remove()), onInterrupt: () => ghosts.forEach((g) => g.remove()) });
    Flip.from(state, {
      targets: cardsInView(root.current),
      duration: 0.7,
      ease: 'back.out(1.5)',
      // A new sort order is a reshuffle: the cards set off in random order and half-turn on the way.
      stagger: shuffle ? { amount: 0.35, from: 'random' } : { amount: 0.18 },
      spin: shuffle ? (i: number) => (i % 2 ? 0.5 : -0.5) : false,
      scale: true,
      prune: true,
      onEnter: (entering) => gsap.fromTo(entering, { opacity: 0, scale: 0.6, rotation: (i: number) => (i % 2 ? 7 : -7), y: 40 }, { opacity: 1, scale: 1, rotation: 0, y: 0, duration: 0.7, ease: 'back.out(1.8)', stagger: { amount: 0.4 }, clearProps: 'opacity,transform' }),
    });
  }, [signature, mode, root]);
}
