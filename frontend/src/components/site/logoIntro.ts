/**
 * The SAULT logo intro from original-ui/index.html, ported line for line.
 * Builds the layered logo into the intro stage, the nav brand and the footer mark, plays the
 * drop / letter-wipe / arc-sweep / fly-to-nav sequence once per session, and honours reduced motion.
 */
import LAYERS from '../../assets/logo-layers.json';

const ORDER = ['S', 'a', 'u', 'l', 't'];
const EASE = { out: 'cubic-bezier(.2,.8,.2,1)', inOut: 'cubic-bezier(.7,0,.2,1)', soft: 'cubic-bezier(.25,.1,.25,1)' };
const KEY = 'sault-intro';

let SWEEP_OK: boolean | null = null;
function sweepSupport() {
  if (SWEEP_OK !== null) return SWEEP_OK;
  try {
    CSS.registerProperty({ name: '--sweep', syntax: '<angle>', inherits: false, initialValue: '0deg' });
    SWEEP_OK = true;
  } catch (e) {
    SWEEP_OK = !!e && (e as Error).name === 'InvalidModificationError';
  }
  if (!document.getElementById('sault-sweep-css')) {
    const css = document.createElement('style');
    css.id = 'sault-sweep-css';
    css.textContent = `.pg-home .logo .arc{--sweep:130deg;
  -webkit-mask-image:conic-gradient(from var(--from) at var(--cx) var(--cy),#000 0deg,#000 var(--sweep),transparent calc(var(--sweep) + 3deg));
          mask-image:conic-gradient(from var(--from) at var(--cx) var(--cy),#000 0deg,#000 var(--sweep),transparent calc(var(--sweep) + 3deg));}
.pg-home .intro .arc{--sweep:0deg}`;
    document.head.appendChild(css);
  }
  return SWEEP_OK;
}

export function buildLogo(el: HTMLElement) {
  el.querySelector(':scope > .logo')?.remove();
  const wrap = document.createElement('div');
  wrap.className = 'logo';
  const disc = document.createElement('div');
  disc.className = 'disc';
  wrap.appendChild(disc);
  for (const [name, d] of Object.entries(LAYERS)) {
    const img = new Image();
    img.src = d.src;
    img.alt = '';
    img.className = 'layer ' + (name.startsWith('arc') ? 'arc' : 'letter');
    img.dataset.name = name;
    Object.assign(img.style, { left: d.l + '%', top: d.t + '%', width: d.w + '%', height: d.h + '%' });
    if (name.startsWith('arc')) {
      img.style.setProperty('--cx', ((50 - d.l) / d.w) * 100 + '%');
      img.style.setProperty('--cy', ((50 - d.t) / d.h) * 100 + '%');
      img.style.setProperty('--from', (name === 'arcTop' ? -72 : 104) + 'deg');
    }
    wrap.appendChild(img);
  }
  el.appendChild(wrap);
  return wrap;
}

export interface IntroHandles {
  replay: () => void;
  destroy: () => void;
}

export function startIntro(root: HTMLElement): IntroHandles {
  const SWEEP = sweepSupport();
  const intro = root.querySelector<HTMLElement>('#intro')!;
  const stage = root.querySelector<HTMLElement>('#stage')!;
  const brand = root.querySelector<HTMLElement>('#brand')!;
  const logo = buildLogo(stage);
  buildLogo(brand);
  const foot = root.querySelector<HTMLElement>('#footMark');
  if (foot) buildLogo(foot);

  let running: Animation[] = [];
  let timers: number[] = [];
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const A = (el: Element, kf: Keyframe[], opt: KeyframeAnimationOptions) => {
    const a = el.animate(kf, { fill: 'both', ...opt });
    running.push(a);
    return a;
  };

  function finish() {
    brand.style.visibility = 'visible';
    intro.hidden = true;
    document.body.classList.remove('intro-running');
    try {
      sessionStorage.setItem(KEY, '1');
    } catch {
      /* ignore */
    }
  }
  function resetRun() {
    running.forEach((a) => a.cancel());
    running = [];
    timers.forEach(clearTimeout);
    timers = [];
    stage.style.transform = '';
  }
  function showFinished() {
    A(logo.querySelector('.disc')!, [{ transform: 'none' }], { duration: 1 });
    logo.querySelectorAll('.letter').forEach((e) => A(e, [{ opacity: 1, transform: 'none', clipPath: 'none' }], { duration: 1 }));
    logo.querySelectorAll<HTMLElement>('.arc').forEach((e) => {
      e.style.setProperty('--sweep', '130deg');
      A(e, [{ opacity: 1 }], { duration: 1 });
    });
  }
  function showPage() {
    resetRun();
    showFinished();
    document.documentElement.classList.remove('js');
    finish();
  }

  function play() {
    resetRun();
    document.documentElement.classList.add('js');
    document.body.classList.add('intro-running');
    intro.hidden = false;
    brand.style.visibility = 'hidden';
    const disc = logo.querySelector('.disc')!;
    const letters = ORDER.map((n) => logo.querySelector(`[data-name="${n}"]`)!);
    const arcs = [...logo.querySelectorAll<HTMLElement>('.arc')];
    if (SWEEP) arcs.forEach((el) => el.style.removeProperty('--sweep'));
    const hero = [...root.querySelectorAll('.hero .reveal')];
    const navBits = [...root.querySelectorAll('.nav .links, .nav-call, .nav .inner > .btn, .menu-toggle')];

    if (reduce()) {
      [disc, ...letters].forEach((e) => A(e, [{ transform: 'none', opacity: 1 }], { duration: 1 }));
      arcs.forEach((e) => {
        e.style.setProperty('--sweep', '130deg');
        A(e, [{ opacity: 1 }], { duration: 1 });
      });
      A(intro, [{ opacity: 1 }, { opacity: 0 }], { duration: 400, delay: 700 });
      [...hero, ...navBits].forEach((e) => A(e, [{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: 800 }));
      timers.push(window.setTimeout(finish, 1100));
      return;
    }
    A(
      disc,
      [
        { transform: 'translateY(-200vh)', easing: 'cubic-bezier(.55,0,.95,.5)' },
        { transform: 'translateY(0)', offset: 0.56, easing: 'cubic-bezier(.25,.6,.4,1)' },
        { transform: 'translateY(-5.5%)', offset: 0.72, easing: 'cubic-bezier(.6,0,.75,.4)' },
        { transform: 'translateY(0)', offset: 0.85, easing: 'cubic-bezier(.25,.6,.4,1)' },
        { transform: 'translateY(-1%)', offset: 0.93, easing: 'cubic-bezier(.6,0,.75,.4)' },
        { transform: 'translateY(0)' },
      ],
      { duration: 800, delay: 500 },
    );
    letters.forEach((el, i) =>
      A(
        el,
        [
          { opacity: 0, transform: 'translateY(38%)', clipPath: 'inset(0 0 100% 0)' },
          { opacity: 1, transform: 'translateY(0)', clipPath: 'inset(0 0 0% 0)' },
        ],
        { duration: 460, delay: 1300 + i * 210, easing: EASE.out },
      ),
    );
    arcs.forEach((el, i) => {
      if (SWEEP) {
        A(el, [{ opacity: 1, '--sweep': '0deg' } as Keyframe, { opacity: 1, '--sweep': '130deg' } as Keyframe], {
          duration: 560,
          delay: 2600 + i * 40,
          easing: 'cubic-bezier(.45,0,.2,1)',
        });
      } else {
        el.style.setProperty('--sweep', '130deg');
        A(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: 2600 });
      }
    });
    const MOVE = 720;
    timers.push(
      window.setTimeout(() => {
        const from = stage.getBoundingClientRect();
        const to = brand.getBoundingClientRect();
        A(stage, [{ transform: 'translate(0,0) scale(1)' }, { transform: `translate(${to.left - from.left}px,${to.top - from.top}px) scale(${to.width / from.width})` }], {
          duration: MOVE,
          easing: EASE.inOut,
        });
        A(intro, [{ backgroundColor: 'rgba(245,235,216,1)' }, { backgroundColor: 'rgba(245,235,216,0)' }], { duration: 420, delay: 180, easing: EASE.soft });
        hero.forEach((e, i) => A(e, [{ opacity: 0, transform: 'translateY(20px)' }, { opacity: 1, transform: 'none' }], { duration: 640, delay: 240 + i * 80, easing: EASE.out }));
        navBits.forEach((e, i) => A(e, [{ opacity: 0 }, { opacity: 1 }], { duration: 420, delay: MOVE - 40 + i * 60, easing: EASE.soft }));
        timers.push(window.setTimeout(finish, MOVE));
      }, 3250),
    );
  }

  let seen = false;
  try {
    seen = sessionStorage.getItem(KEY) === '1';
  } catch {
    /* ignore */
  }
  if (!location.hash) scrollTo(0, 0);
  let cancelled = false;
  // Background tabs pause image decoding and animation frames: show the finished page straight away.
  if (document.visibilityState === 'hidden') {
    showPage();
    return { replay: () => play(), destroy: () => ((cancelled = true), resetRun(), document.documentElement.classList.remove('js')) };
  }
  const decoded = Promise.all([...stage.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
  Promise.race([decoded, new Promise((r) => setTimeout(r, 2500))]).then(() => {
    if (cancelled) return;
    // Opened in a background tab: animation frames are paused, so just show the page.
    if (document.visibilityState === 'hidden') return showPage();
    requestAnimationFrame(seen ? showPage : play);
  });

  return {
    replay: () => {
      scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      setTimeout(play, 30);
    },
    destroy: () => {
      cancelled = true;
      resetRun();
      document.documentElement.classList.remove('js');
      document.body.classList.remove('intro-running');
    },
  };
}
