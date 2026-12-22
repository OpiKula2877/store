import { calm } from './motion';
import { pickRandom } from './picker';
import { onShown } from './shown';
import { onSwipe } from './swipe';

const stage = document.querySelector<HTMLElement>('[data-stage]')!;
const track = stage.querySelector<HTMLElement>('[data-slides]')!;
const bar = stage.querySelector<HTMLElement>('[data-dots]')!;
const prev = stage.querySelector<HTMLElement>('[data-prev]')!;
const next = stage.querySelector<HTMLElement>('[data-next]')!;
const dice = stage.querySelector<HTMLElement>('[data-surprise]')!;
const allSlides = [...stage.querySelectorAll<HTMLElement>('[data-slide]')];
const allDots = [...stage.querySelectorAll<HTMLElement>('[data-go]')];
// What the filters let through
let slides = allSlides;
let dots = allDots;
let n = slides.length;
let at = 0;
let spinning = false;
// Icons under the stage: how many fit at once and which page of them is out
const DOT = 52;
let fit = n;
let page = 0;

function showPage(p: number) {
  const pages = Math.ceil(n / fit);
  page = (p + pages) % pages;
  dots.forEach((dot, i) => (dot.hidden = Math.floor(i / fit) !== page));
}

function show(index: number) {
  at = (index + n) % n;
  slides.forEach((slide, i) => {
    const half = Math.floor(n / 2);
    const offset = ((i - at + half + n) % n) - half;
    slide.style.setProperty('--o', String(offset));
    slide.style.setProperty('--a', String(Math.abs(offset)));
    slide.classList.toggle('on', i === at);
    slide.classList.toggle('far', Math.abs(offset) > 2);
    slide.inert = i !== at;
    slide.ariaHidden = i === at ? null : 'true';
    // The ones about to be reached should already have their pictures.
    if (Math.abs(offset) <= 1) slide.querySelectorAll('img').forEach((img) => (img.loading = 'eager'));
  });
  dots.forEach((dot, i) => (i === at ? dot.setAttribute('aria-current', 'true') : dot.removeAttribute('aria-current')));
  showPage(Math.floor(at / fit));
  document.documentElement.style.setProperty('--room', slides[at].dataset.color!);
}

/** Counts how many icons fit between the arrows. When not all do, the arrows turn pages. */
function measure() {
  const { paddingLeft, paddingRight, columnGap } = getComputedStyle(bar.parentElement!);
  const around = prev.offsetWidth + next.offsetWidth + dice.offsetWidth + parseFloat(getComputedStyle(dice).marginLeft) + 3 * parseFloat(columnGap);
  const room = stage.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight) - around;
  fit = Math.min(n, Math.max(1, Math.floor((room + 4) / DOT)));
  const paged = fit < n;
  bar.style.minWidth = paged ? `${fit * DOT - 4}px` : '';
  for (const arrow of [prev, next]) {
    arrow.dataset.appLabel ??= arrow.ariaLabel!;
    arrow.ariaLabel = (paged ? arrow.dataset.pageLabel : arrow.dataset.appLabel)!;
  }
  showPage(Math.floor(at / fit));
}
const turn = (by: number) => {
  if (spinning) return;
  if (fit < n) showPage(page + by);
  else show(at + by);
};

/** Spins like a slot machine: fast at first, then slower, and stops on a random app. */
function surprise() {
  if (spinning) return;
  const stop = (at + 1 + Math.floor(Math.random() * (n - 1))) % n;
  if (calm.matches) return show(stop);
  spinning = true;
  stage.classList.add('spinning');
  let left = (n < 8 ? n * 2 : n) + ((stop - at + n) % n);
  const step = () => {
    show(at + 1);
    left--;
    if (left > 0) return setTimeout(step, 70 + 420 / (left + 1) ** 1.1);
    spinning = false;
    stage.classList.remove('spinning');
    waiting?.();
    waiting = undefined;
  };
  step();
}

prev.addEventListener('click', () => turn(-1));
next.addEventListener('click', () => turn(1));
dice.addEventListener('click', surprise);
allDots.forEach((dot) => dot.addEventListener('click', () => spinning || show(dots.indexOf(dot))));
stage.addEventListener('keydown', (e) => {
  if (spinning || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
  e.preventDefault();
  show(at + (e.key === 'ArrowRight' ? 1 : -1));
});

// Slides at the sides are inert, so a click on them lands on the track.
track.addEventListener('click', (e) => {
  if (spinning || (e.target as HTMLElement).closest('.slide.on a')) return;
  const box = track.getBoundingClientRect();
  const x = (e.clientX - box.left) / box.width;
  if (x < 0.22) show(at - 1);
  else if (x > 0.78) show(at + 1);
});

onSwipe(track, {
  move: (dx) => {
    track.classList.add('dragging');
    track.style.setProperty('--drag', String(dx / track.clientWidth));
  },
  end: (d) => {
    track.classList.remove('dragging');
    track.style.setProperty('--drag', '0');
    if (d && !spinning) show(at - d);
  },
});

// The front app leans towards the pointer.
if (matchMedia('(hover: hover)').matches) {
  let frame = 0;
  stage.addEventListener('pointermove', (e) => {
    if (frame || calm.matches) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const box = stage.getBoundingClientRect();
      track.style.setProperty('--tilt-x', ((e.clientX - box.left) / box.width - 0.5).toFixed(3));
      track.style.setProperty('--tilt-y', ((e.clientY - box.top) / box.height - 0.5).toFixed(3));
    });
  });
  stage.addEventListener('pointerleave', () => {
    track.style.setProperty('--tilt-x', '0');
    track.style.setProperty('--tilt-y', '0');
  });
}

new ResizeObserver(measure).observe(stage);

let waiting: (() => void) | undefined;
onShown(function apply(slugs) {
  // Let the roulette finish first.
  if (spinning) {
    waiting = () => apply(slugs);
    return;
  }
  const front = slides[at];
  const keep = allSlides.map((s) => !slugs || slugs.includes(s.dataset.slug!));
  allSlides.forEach((s, i) => {
    s.hidden = !keep[i];
    if (s.hidden) s.classList.remove('on');
  });
  allDots.forEach((d, i) => (d.hidden = !keep[i]));
  slides = allSlides.filter((_, i) => keep[i]);
  dots = allDots.filter((_, i) => keep[i]);
  n = slides.length;
  at = Math.max(0, slides.indexOf(front));
  measure();
  show(at);
});

if (new URLSearchParams(location.search).has('surprise')) {
  history.replaceState(null, '', location.pathname);
  setTimeout(matchMedia('(max-width: 720px)').matches ? pickRandom : surprise, 500);
}
