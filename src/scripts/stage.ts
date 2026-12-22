import { calm } from './motion';
import { pickRandom } from './picker';
import { onSwipe } from './swipe';

const stage = document.querySelector<HTMLElement>('[data-stage]')!;
const track = stage.querySelector<HTMLElement>('[data-slides]')!;
const slides = [...stage.querySelectorAll<HTMLElement>('[data-slide]')];
const dots = [...stage.querySelectorAll<HTMLElement>('[data-go]')];
const n = slides.length;
let at = 0;
let spinning = false;

function show(index: number) {
  at = (index + n) % n;
  slides.forEach((slide, i) => {
    const half = Math.floor(n / 2);
    const offset = ((i - at + half + n) % n) - half;
    slide.style.setProperty('--o', String(offset));
    slide.style.setProperty('--a', String(Math.abs(offset)));
    slide.classList.toggle('on', i === at);
    slide.inert = i !== at;
    slide.ariaHidden = i === at ? null : 'true';
    // The ones about to be reached should already have their pictures.
    if (Math.abs(offset) <= 1) slide.querySelectorAll('img').forEach((img) => (img.loading = 'eager'));
  });
  dots.forEach((dot, i) => (i === at ? dot.setAttribute('aria-current', 'true') : dot.removeAttribute('aria-current')));
  document.documentElement.style.setProperty('--room', slides[at].dataset.color!);
}

/** Spins like a slot machine: fast at first, then slower, and stops on a random app. */
function surprise() {
  if (spinning) return;
  const stop = (at + 1 + Math.floor(Math.random() * (n - 1))) % n;
  if (calm.matches) return show(stop);
  spinning = true;
  stage.classList.add('spinning');
  let left = n * 2 + ((stop - at + n) % n);
  const step = () => {
    show(at + 1);
    left--;
    if (left > 0) return setTimeout(step, 70 + 420 / (left + 1) ** 1.1);
    spinning = false;
    stage.classList.remove('spinning');
  };
  step();
}

stage.querySelector('[data-prev]')!.addEventListener('click', () => spinning || show(at - 1));
stage.querySelector('[data-next]')!.addEventListener('click', () => spinning || show(at + 1));
stage.querySelector('[data-surprise]')!.addEventListener('click', surprise);
dots.forEach((dot, i) => dot.addEventListener('click', () => spinning || show(i)));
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

if (new URLSearchParams(location.search).has('surprise')) {
  history.replaceState(null, '', location.pathname);
  setTimeout(matchMedia('(max-width: 720px)').matches ? pickRandom : surprise, 500);
}
