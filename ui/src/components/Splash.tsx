import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cachedSettings } from '../state/settings';
import { reducedMotion, spinMark, SpinStack } from './Logo';

/**
 * Launch splash, ported from iOS `SplashOverlayView`:
 *  1. 0 – 1060 ms: the bare mark turns one edge (120°) on the whip curve, with motion-blur ghosts.
 *  2. 1060 – 1720 ms: rack-focus handoff — the mark blurs out and grows while the app
 *     underneath comes into focus (blur 28 → 0 px, scale .96 → 1).
 * Plays once per window session; click skips it; reduced motion skips it entirely.
 * Settings -> Appearance can turn it off, and "preview splash" replays it (the `nw:splash` event).
 */
const SPIN = 1060;
const HANDOFF = 660;
const HANDOFF_EASE = 'cubic-bezier(0.32, 0, 0.18, 1)';
const SEEN_KEY = 'nw_splash_seen';

export function Splash() {
  const [show, setShow] = useState(() => !sessionStorage.getItem(SEEN_KEY) && cachedSettings()['appearance.splash'] && !reducedMotion());
  const [run, setRun] = useState(0);
  const overlay = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const replay = () => {
      if (reducedMotion()) return;
      setShow(true);
      setRun((n) => n + 1);
    };
    window.addEventListener('nw:splash', replay);
    return () => window.removeEventListener('nw:splash', replay);
  }, []);

  useEffect(() => {
    if (!show) return;
    sessionStorage.setItem(SEEN_KEY, '1');
    const root = overlay.current!;
    const stack = root.querySelector<HTMLElement>('.logo-stack')!;
    const app = document.querySelector<HTMLElement>('.app');
    const animations: Animation[] = [];
    const play = (el: Element | null, frames: Keyframe[], opts: KeyframeAnimationOptions) => {
      if (el) animations.push(el.animate(frames, { fill: 'both', ...opts }));
    };

    spinMark(stack, SPIN);
    play(stack, [{ scale: 1 }, { scale: 1.06 }, { scale: 1 }], { duration: SPIN, easing: 'ease-in-out' });
    // Handoff (forwards only, so it doesn't override the spin while waiting): mark out of focus, backdrop away, app into focus.
    play(stack, [{ filter: 'blur(0px)', scale: 1, opacity: 1 }, { filter: 'blur(32px)', scale: 1.18, opacity: 0 }], { delay: SPIN, duration: HANDOFF, easing: HANDOFF_EASE, fill: 'forwards' });
    play(root.querySelector('.splash-glow'), [{ opacity: 1 }, { opacity: 0 }], { delay: SPIN, duration: HANDOFF * 0.8, easing: HANDOFF_EASE, fill: 'forwards' });
    play(root, [{ backgroundColor: 'var(--paper)' }, { backgroundColor: 'transparent' }], { delay: SPIN, duration: HANDOFF * 0.85, easing: HANDOFF_EASE, fill: 'forwards' });
    play(app, [{ filter: 'blur(28px)', scale: 0.96 }, { filter: 'blur(28px)', scale: 0.96, offset: SPIN / (SPIN + HANDOFF), easing: HANDOFF_EASE }, { filter: 'blur(0px)', scale: 1 }], { duration: SPIN + HANDOFF, easing: 'linear' });

    const done = window.setTimeout(() => setShow(false), SPIN + HANDOFF + 40);
    return () => {
      window.clearTimeout(done);
      animations.forEach((a) => a.cancel());
      delete stack.dataset.spinning;
    };
  }, [show, run]);

  if (!show) return null;
  // Portal to <body>: the app root is what gets blurred, so the splash must live outside it.
  return createPortal(
    <div key={run} ref={overlay} className="splash" role="presentation" onPointerDown={() => setShow(false)}>
      <div className="splash-glow" />
      <SpinStack size={126} ghosts={5} />
    </div>,
    document.body,
  );
}
