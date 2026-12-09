/**
 * Desktop window chrome. The desktop app has no native title bar: the system window buttons float
 * over a corner of the page (Window Controls Overlay). This module tells CSS where they are —
 * `data-wco` on <html> plus --wco-left / --wco-right / --wco-height, in page pixels (the page's
 * text-size zoom included) — and tells the window which theme the page shows.
 * In a plain browser none of this exists and every value stays 0.
 */
type Overlay = EventTarget & { visible: boolean; getTitlebarAreaRect(): DOMRect };

const overlay = (): Overlay | undefined => (navigator as Navigator & { windowControlsOverlay?: Overlay }).windowControlsOverlay;

function measure() {
  const wco = overlay();
  const root = document.documentElement;
  if (!wco?.visible) {
    delete root.dataset.wco;
    return;
  }
  const area = wco.getTitlebarAreaRect();
  const zoom = Number(getComputedStyle(root).zoom) || 1;
  root.dataset.wco = 'on';
  root.style.setProperty('--wco-left', `${area.x / zoom}px`);
  root.style.setProperty('--wco-right', `${Math.max(0, window.innerWidth - area.x - area.width) / zoom}px`);
  root.style.setProperty('--wco-height', `${area.height / zoom}px`);
}

/** Starts following the overlay's geometry; returns the cleanup. */
export function installWindowChrome() {
  const wco = overlay();
  if (!wco) return () => {};
  measure();
  wco.addEventListener('geometrychange', measure);
  return () => wco.removeEventListener('geometrychange', measure);
}

/** After the theme or text size changed: re-measure, and match the window buttons to the theme. */
export function syncWindowChrome(dark: boolean) {
  measure();
  (window as Window & { nodeweare?: { setTheme?: (dark: boolean) => void } }).nodeweare?.setTheme?.(dark);
}
