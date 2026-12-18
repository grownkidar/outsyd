import { browserLandingPath } from '@/lib/browser-landing';
import { ticketPaymentReference } from '@/lib/ticket-view';

// Run before the first paint. A resumed document never runs this script again.
export const initializeMobileSplash = `(() => {
  if (location.pathname === ${JSON.stringify(browserLandingPath)}) return;
  if (location.pathname === '/tickets') {
    const references = new URLSearchParams(location.search).getAll('reference');
    if (references.length === 1 && ${ticketPaymentReference}.test(references[0])) return;
  }
  const phoneViewport = matchMedia('(max-width: 700px)').matches;
  const rotatedPhone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) <= 700;
  if ((!phoneViewport && !rotatedPhone) || performance.getEntriesByType('navigation')[0]?.type === 'back_forward') return;

  let root = document.documentElement;
  let started;
  let timer;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const duration = reduced ? 400 : 1820;
  const observer = new MutationObserver(syncSplash);
  function finish() {
    observer.disconnect();
    delete root.dataset.mobileLaunch;
    root.style.removeProperty('--splash-elapsed');
    clearTimeout(timer);
    document.removeEventListener('animationend', onAnimation);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', finish);
  }
  function onAnimation(event) {
    if (event.animationName === 'splash-exit' && performance.now() - started >= duration - 80) finish();
  }
  function syncSplash() {
    const elapsed = performance.now() - started;
    if (elapsed >= duration) return finish();
    if (root !== document.documentElement) {
      root = document.documentElement;
      observer.observe(root,{attributes:true,attributeFilter:['data-mobile-launch']});
    }
    if (!('mobileLaunch' in root.dataset)) {
      root.style.setProperty('--splash-elapsed', Math.round(elapsed) + 'ms');
      root.dataset.mobileLaunch = '';
    }
  }
  function onVisibility() {
    if (document.visibilityState !== 'visible') {
      if (started !== undefined) finish();
      return;
    }
    if (started !== undefined) return;
    started = performance.now();
    root.dataset.mobileLaunch = '';
    // A client redraw can discard the pre-render attribute while the splash is playing.
    observer.observe(root,{attributes:true,attributeFilter:['data-mobile-launch']});
    observer.observe(document,{childList:true});
    timer = setTimeout(finish, duration + (reduced ? 0 : 230));
  }
  document.addEventListener('animationend', onAnimation);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', finish);
  onVisibility();
})();`;

export function MobileSplash() {
  return <div className="mobile-splash" aria-hidden="true">
    <svg className="splash-logo" viewBox="196 235 600 140" fill="currentColor" fillRule="evenodd" focusable="false">
      <path className="splash-letters" d="M784 351l0 -107 -18 0 0 43c-1,0 -1,0 -2,-1 -1,-4 -2,-8 -5,-11 -2,-4 -6,-7 -10,-9 -5,-2 -8,-3 -14,-4 -5,-1 -12,0 -17,1 -4,1 -9,3 -12,6 -1,0 -2,1 -3,2 -2,1 -2,1 -4,3 -3,5 -5,7 -7,13 -1,1 -1,3 -1,4 -1,4 -2,8 -2,13l0 4c0,5 1,10 2,15 1,2 2,5 3,7 2,3 3,5 5,8 1,1 4,3 5,4l3 2c9,6 18,7 30,6 6,0 15,-3 19,-8 1,0 1,0 2,-1l3 -4c2,-2 5,-9 5,-13l1 0 0 27 17 0zm-66 -82c-10,1 -16,7 -19,16 -4,14 1,30 9,40 2,3 4,5 6,8 7,6 17,12 27,11 10,0 16,-7 19,-16 3,-9 0,-20 -3,-29 -3,-6 -7,-13 -12,-18 -7,-7 -17,-13 -27,-12zm-105 95c18,0 24,2 35,-20l38 -83 -20 0 -20 46 -8 20 -2 0 -8 -20 -22 -46 -21 0 43 90c-19,0 -20,0 -27,0l0 13 12 0zm-70 -13c24,0 40,-10 40,-26 0,-14 -9,-21 -29,-23l-20 -3c-13,-2 -17,-4 -17,-11 0,-8 6,-11 22,-11 18,0 24,5 24,15l0 1 18 0 0 0c0,-21 -16,-31 -42,-31 -26,0 -40,11 -40,25 0,15 10,22 26,24l24 3c12,1 16,4 16,11 0,7 -5,11 -22,11 -18,0 -24,-4 -24,-15l0 -1 -19 0 0 0c0,20 16,31 43,31zm-49 0l0 -17 -16 0c-10,0 -15,-3 -15,-13l0 -40 31 0 0 -16 -31 0 0 -21 -19 0 0 21 -14 0 0 16 14 0 0 41c0,21 12,29 30,29l20 0zm-125 0c22,0 33,-14 36,-29l1 0 0 29 17 0 0 -87 -53 0c9,3 18,11 25,22 11,19 9,41 -5,49 -13,8 -33,-2 -44,-21 -11,-20 -9,-42 4,-49 1,-1 2,-1 2,-1l-19 0 0 51c0,20 12,36 36,36z"/>
      <path className="splash-symbol" d="M259 273l0 -16c-11,0 -22,2 -31,8 -16,9 -26,26 -26,46 0,31 26,55 57,53l0 -30c-19,-4 -46,-24 -37,-46 5,-12 20,-17 37,-15zm39 70c16,-9 26,-26 26,-46 0,-31 -26,-55 -56,-53l0 31c17,4 42,24 33,45 -4,11 -18,17 -33,16l0 15c10,0 21,-2 30,-8z"/>
    </svg>
  </div>;
}
