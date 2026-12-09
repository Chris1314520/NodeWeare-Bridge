/**
 * Mac-style scrollbars: hidden until something scrolls. While an element (or the page) scrolls it
 * carries `is-scrolling`, which base.css uses to show a thin thumb; it fades out shortly after.
 */
const IDLE_MS = 900;

export function installScrollActivity() {
  const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>();
  const onScroll = (e: Event) => {
    const el = e.target instanceof Element ? e.target : document.scrollingElement;
    if (!el) return;
    el.classList.add('is-scrolling');
    clearTimeout(timers.get(el));
    timers.set(el, setTimeout(() => el.classList.remove('is-scrolling'), IDLE_MS));
  };
  // Scroll events don't bubble; capture sees every scroller.
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  return () => document.removeEventListener('scroll', onScroll, { capture: true });
}
