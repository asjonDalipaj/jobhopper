import { useEffect, useRef } from 'react';
import { stickerUrl } from '../utils/stickerUrl';

const POSE = { base: 1, cheer: 6, love: 10, pearl: 15, wink: 16 } as const;

/**
 * Hopper, the mascot, ambling back and forth along the hero with a little pose gag at each end.
 * GSAP runs inside one gsap.context, so unmounting (or React StrictMode's double mount) reverts every tween.
 * It pauses while the hero is scrolled out of view and stays a still sticker under reduced motion.
 */
export function Hopper() {
  const box = useRef<HTMLDivElement>(null);
  const walker = useRef<HTMLDivElement>(null);
  const bob = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const host = box.current, el = walker.current, bb = bob.current, bw = body.current, face = img.current;
    if (!host || !el || !bb || !bw || !face || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let cancelled = false;
    let ctx: { revert: () => void } | undefined;
    let observer: IntersectionObserver | undefined;

    void import('gsap').then(({ gsap }) => {
      if (cancelled) return;
      Object.values(POSE).forEach((pose) => { new Image().src = stickerUrl(pose); });
      const setPose = (pose: number) => { face.src = stickerUrl(pose); };
      let visible = true;
      let lapTimeline: gsap.core.Timeline | undefined;
      const steps: gsap.core.Animation[] = [];

      ctx = gsap.context(() => {
        const gags = [
          () => { setPose(POSE.cheer); return gsap.timeline().to(el, { y: -24, duration: 0.32, ease: 'power2.out' }).to(el, { y: 0, duration: 0.4, ease: 'bounce.out' }).to(el, { y: -24, duration: 0.32, ease: 'power2.out' }).to(el, { y: 0, duration: 0.4, ease: 'bounce.out' }); },
          () => { setPose(POSE.love); return gsap.timeline().to(face, { scale: 1.1, duration: 0.35, yoyo: true, repeat: 3, ease: 'sine.inOut' }); },
          () => { setPose(POSE.pearl); return gsap.timeline().to(face, { rotation: -6, duration: 0.3, yoyo: true, repeat: 3, ease: 'sine.inOut' }); },
          () => { setPose(POSE.wink); return gsap.timeline().to({}, { duration: 1.4 }); },
        ];
        let gag = 0, dir = 1;
        const room = () => Math.max(0, host.clientWidth - el.clientWidth);
        const bobbing = gsap.timeline({ paused: true, repeat: -1 })
          .to(bb, { y: -7, rotation: 3, duration: 0.3, ease: 'sine.inOut', transformOrigin: '50% 100%' })
          .to(bb, { y: 0, rotation: -3, duration: 0.3, ease: 'sine.inOut' });
        const breathing = gsap.to(bw, { scaleY: 0.97, scaleX: 1.02, duration: 1.2, repeat: -1, yoyo: true, ease: 'sine.inOut', transformOrigin: '50% 100%' });
        steps.push(bobbing, breathing);
        gsap.set(el, { x: 0, scaleX: 1, transformOrigin: '50% 100%' });

        const lap = () => {
          lapTimeline = gsap.timeline()
            .call(() => { setPose(POSE.base); gsap.set(el, { scaleX: dir }); bobbing.play(); })
            .to(el, { x: dir > 0 ? room() : 0, duration: Math.max(7, room() / 32), ease: 'sine.inOut' })
            .call(() => { bobbing.pause(); gsap.to(bb, { y: 0, rotation: 0, duration: 0.25 }); })
            .to({}, { duration: 0.3 })
            .add(() => gags[gag++ % gags.length]())
            .to({}, { duration: 0.5 })
            .call(() => { dir *= -1; lap(); });
          if (!visible) lapTimeline.pause();
        };
        lap();
      }, host);

      observer = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        lapTimeline?.paused(!visible);
        // The bob only runs while a lap is walking; the breathing loop can always follow the hero.
        steps[1]?.paused(!visible);
      });
      observer.observe(host);
    });

    return () => {
      cancelled = true;
      observer?.disconnect();
      ctx?.revert();
    };
  }, []);

  return (
    <div ref={box} className="relative mt-1 h-[92px] sm:h-[104px]" aria-hidden="false">
      <div className="absolute inset-x-[6%] bottom-1.5 border-t-[3px] border-dashed border-line" aria-hidden="true" />
      <div ref={walker} className="absolute bottom-2 left-0 z-[1] w-[92px] sm:w-[116px]">
        <div ref={bob}>
          <div ref={body}>
            <img ref={img} src={stickerUrl(POSE.base)} alt="Hopper, the JobHopper hermit crab" className="block h-auto w-full" draggable={false} />
          </div>
        </div>
      </div>
    </div>
  );
}
