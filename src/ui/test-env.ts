// jsdom lacks a few browser APIs the canonical components (base-ui) read when they mount (reduced-motion query, element observers).
// UI tests import this first so the real components render, instead of being replaced by mocks.
const w = window as any;
if (typeof w.matchMedia !== 'function') {
  w.matchMedia = (query: string) => ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false });
}
if (typeof w.ResizeObserver !== 'function') {
  w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
}
if (typeof w.IntersectionObserver !== 'function') {
  w.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } root = null; rootMargin = ''; thresholds = []; };
}
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
if (!(Element.prototype as any).hasPointerCapture) { (Element.prototype as any).hasPointerCapture = () => false; (Element.prototype as any).setPointerCapture = () => {}; (Element.prototype as any).releasePointerCapture = () => {}; }
export {};
