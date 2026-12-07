import React, { useRef } from 'react';

/**
 * NodeWeare triangle mark, same geometry as iOS `NodeWeareTriangleLogo`: an equilateral
 * triangle around its centroid (so a 120° turn lands vertex on vertex), two ink nodes
 * on top and the blue node at the bottom.
 */
const R = 34; // circumradius in a 100-unit box
const vertex = (deg: number) => [50 + Math.cos((deg * Math.PI) / 180) * R, 50 + Math.sin((deg * Math.PI) / 180) * R] as const;
const [TL, TR, BOTTOM] = [vertex(-150), vertex(-30), vertex(90)];
const TRIANGLE = `M${TL[0]} ${TL[1]}L${TR[0]} ${TR[1]}L${BOTTOM[0]} ${BOTTOM[1]}Z`;
const DOT = R * 0.42;

export function LogoMark({ size = 22, className = '' }: { size?: number; className?: string }) {
  return (
    <svg className={`logo-mark ${className}`} width={size} height={size} viewBox="0 0 100 100" aria-hidden>
      <path d={TRIANGLE} fill="none" stroke="var(--logo-ink)" strokeWidth={R * 0.28} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={TL[0]} cy={TL[1]} r={DOT} fill="var(--logo-ink)" />
      <circle cx={TR[0]} cy={TR[1]} r={DOT} fill="var(--logo-ink)" />
      <circle cx={BOTTOM[0]} cy={BOTTOM[1]} r={DOT} fill="var(--accent)" />
    </svg>
  );
}

/** iOS whip curve: steep ease-in, fast middle, long settle. */
export const WHIP = 'cubic-bezier(0.78, 0, 0.14, 1)';
/** OS "reduce motion", or Settings -> Appearance -> reduce motion (mirrored on <html data-motion>). */
export const reducedMotion = () =>
  document.documentElement.dataset.motion === 'reduce' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Spin the mark one edge (120°) with trailing ghosts that read as motion blur:
 * each ghost runs the same turn a few ms late, blurred and faint.
 */
export function spinMark(stack: HTMLElement | null, duration = 960) {
  if (!stack || reducedMotion() || stack.dataset.spinning) return;
  stack.dataset.spinning = '1';
  window.setTimeout(() => delete stack.dataset.spinning, duration);
  const from = Number(stack.dataset.angle || 0);
  const to = from + 120;
  stack.dataset.angle = String(to % 360);
  stack.querySelectorAll<SVGElement>('.logo-mark').forEach((el, i) => {
    const lag = i * 18;
    const turn = el.animate(
      [
        { transform: `rotate(${from}deg)`, filter: 'blur(0px)' },
        { transform: `rotate(${from + 60}deg)`, filter: `blur(${i ? 0.9 + i * 0.7 : 0.8}px)`, offset: 0.5 },
        { transform: `rotate(${to}deg)`, filter: 'blur(0px)' },
      ],
      { duration, delay: lag, easing: WHIP, fill: 'both' },
    );
    // Keep the end angle as a plain style so repeated spins don't pile up filled animations.
    turn.finished.then(() => { turn.commitStyles(); turn.cancel(); }).catch(() => {});
    if (i) el.animate([{ opacity: 0 }, { opacity: 0.34 - i * 0.07, offset: 0.45 }, { opacity: 0 }], { duration: duration + lag, easing: 'linear' });
  });
}

/** Ghost layers under the visible mark (hidden until a spin). */
export function SpinStack({ size, ghosts = 3 }: { size: number; ghosts?: number }) {
  return (
    <span className="logo-stack" style={{ width: size, height: size }}>
      <LogoMark size={size} className="logo-main" />
      {Array.from({ length: ghosts }, (_, i) => <LogoMark key={i} size={size} className="logo-ghost" />)}
    </span>
  );
}

/** Brand mark that spins on click, like the interactive logo on iOS. */
export function SpinningLogo({ size = 22 }: { size?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  return (
    <span ref={ref} className="logo-spin" onPointerDown={() => spinMark(ref.current?.querySelector('.logo-stack') as HTMLElement)}>
      <SpinStack size={size} />
    </span>
  );
}
