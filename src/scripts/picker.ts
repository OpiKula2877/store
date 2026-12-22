import { calm } from './motion';
import { onShown } from './shown';

const picker = document.querySelector<HTMLElement>('[data-picker]')!;
const all = [...picker.querySelectorAll<HTMLElement>('[data-pick]')];
let picks = all;
const status = picker.querySelector<HTMLElement>('[data-pick-status]')!;
let n = picks.length;
const STEPS = 14;
let at = 0;
let rolling = false;

function show(index: number) {
  picker.querySelector('.pick.on')?.classList.remove('on');
  at = index % n;
  picks[at].classList.add('on');
}

function land() {
  rolling = false;
  picker.classList.remove('rolling');
  status.textContent = picks[at].querySelector('h2')!.textContent;
  document.documentElement.style.setProperty('--room', picks[at].dataset.color!);
}

/** Flips through the apps, slower and slower, and stops on a random one. */
export function pickRandom() {
  if (rolling) return;
  const stop = (at + 1 + Math.floor(Math.random() * (n - 1))) % n;
  if (calm.matches) {
    show(stop);
    return land();
  }
  rolling = true;
  picker.classList.add('rolling');
  // Start where the last step lands on the chosen app.
  let left = STEPS;
  const step = () => {
    show(stop - left + 1 + n * STEPS);
    left--;
    if (left) setTimeout(step, 60 + 260 / left);
    else land();
  };
  step();
}

onShown((slugs) => {
  const front = picker.querySelector<HTMLElement>('.pick.on')!;
  picks = all.filter((p) => !slugs || slugs.includes(p.dataset.slug!));
  n = picks.length;
  at = picks.indexOf(front);
  if (at < 0) {
    show(0);
    if (!rolling) land();
  }
});

picker.querySelector('[data-pick-random]')!.addEventListener('click', pickRandom);
