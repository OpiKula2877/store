import { calm } from './motion';
import { onSwipe } from './swipe';

const FIRST = 1000;
const EVERY = 4000;
const REWIND = 240;
const LEAVE = 380;

/**
 * The stack of screenshots on a card. While the pointer is over the card the front one
 * slides away and goes to the back; when the pointer leaves, the stack winds back to the first.
 */
class Deck {
  private panels: HTMLElement[];
  private front = 0;
  private timer = 0;
  private video: HTMLVideoElement | null;

  constructor(private root: HTMLElement) {
    const deck = root.querySelector<HTMLElement>('[data-deck]')!;
    this.panels = [...deck.querySelectorAll<HTMLElement>('.panel')];
    this.video = deck.querySelector('video');

    root.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && this.play());
    root.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && this.rewind());
    root.addEventListener('focusin', () => root.matches(':has(:focus-visible)') && this.play());
    root.addEventListener('focusout', (e) => !root.contains(e.relatedTarget as Node) && this.rewind());
    onSwipe(root, { end: (d) => (d < 0 ? this.next() : d > 0 && this.prev()) }, true);
  }

  private place() {
    const n = this.panels.length;
    this.panels.forEach((p, i) => p.style.setProperty('--k', String((i - this.front + n) % n)));
  }

  next() {
    const leaving = this.panels[this.front];
    leaving.classList.add('gone');
    this.front = (this.front + 1) % this.panels.length;
    this.place();
    setTimeout(() => {
      if (leaving === this.panels[this.front]) return leaving.classList.remove('gone');
      // It is invisible now: put it at the back without an animation, then let it fade in.
      leaving.classList.add('still', 'hidden');
      leaving.classList.remove('gone');
      leaving.getBoundingClientRect();
      leaving.classList.remove('still', 'hidden');
    }, LEAVE);
  }

  prev() {
    const n = this.panels.length;
    const coming = this.panels[(this.front - 1 + n) % n];
    coming.classList.add('still', 'gone');
    coming.getBoundingClientRect();
    coming.classList.remove('still');
    this.front = (this.front - 1 + n) % n;
    this.place();
    coming.classList.remove('gone');
  }

  private play() {
    clearTimeout(this.timer);
    if (calm.matches) return;
    const video = this.video;
    if (!video) return this.cycle();
    video.src ||= video.dataset.src!;
    video.play().then(
      () => this.root.classList.add('playing'),
      (e: DOMException) => {
        // AbortError only means the pointer left before the video started.
        if (e.name === 'AbortError') return;
        this.video = null;
        this.cycle();
      },
    );
  }

  private cycle() {
    const step = () => {
      this.next();
      this.timer = window.setTimeout(step, EVERY);
    };
    this.timer = window.setTimeout(step, FIRST);
  }

  private rewind() {
    clearTimeout(this.timer);
    this.root.classList.remove('playing');
    this.video?.pause();
    const step = () => {
      if (!this.front) return;
      this.prev();
      this.timer = window.setTimeout(step, REWIND);
    };
    step();
  }
}

export const startDecks = () => document.querySelectorAll<HTMLElement>('[data-card]').forEach((card) => new Deck(card));
