// The page is shared by both languages. Under /cs/ it speaks Czech.
const czech = location.pathname.startsWith('/cs/');
const start = document.querySelector<HTMLButtonElement>('[data-start]')!;
if (czech) {
  document.documentElement.lang = 'cs';
  for (const el of document.querySelectorAll<HTMLElement>('[data-cs]')) el.textContent = el.dataset.cs!;
  document.querySelector<HTMLAnchorElement>('[data-home]')!.href = '/cs/';
  document.title = document.querySelector('h1')!.textContent!;
}

const game = document.querySelector<HTMLElement>('[data-game]')!;
const canvas = game.querySelector<HTMLCanvasElement>('[data-canvas]')!;
const score = game.querySelector<HTMLElement>('[data-score]')!;
const ctx = canvas.getContext('2d')!;
const icons = (JSON.parse(game.dataset.icons!) as string[]).map((src) => Object.assign(new Image(), { src }));

const ICON = 56;
const TRAY = 104;
interface Drop {
  x: number;
  y: number;
  speed: number;
  turn: number;
  img: HTMLImageElement;
}
let drops: Drop[] = [];
let tray = 0;
let caught = 0;
let missed = 0;
let wait = 0;
let last = 0;
let running = false;
const held = new Set<string>();

const width = () => canvas.clientWidth;
const height = () => canvas.clientHeight;

function resize() {
  const ratio = Math.min(2, devicePixelRatio);
  canvas.width = width() * ratio;
  canvas.height = height() * ratio;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  tray = Math.min(Math.max(tray || width() / 2, TRAY / 2), width() - TRAY / 2);
}

function draw() {
  ctx.clearRect(0, 0, width(), height());
  for (const d of drops) {
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.rotate(d.turn);
    ctx.beginPath();
    ctx.roundRect(-ICON / 2, -ICON / 2, ICON, ICON, 13);
    ctx.clip();
    ctx.drawImage(d.img, -ICON / 2, -ICON / 2, ICON, ICON);
    ctx.restore();
  }
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.roundRect(tray - TRAY / 2, height() - 34, TRAY, 14, 7);
  ctx.fill();
  for (let i = 0; i < 3; i++) {
    ctx.globalAlpha = i < 3 - missed ? 1 : 0.2;
    ctx.beginPath();
    ctx.arc(width() - 26 - i * 20, 30, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function frame(now: number) {
  if (!running) return;
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (held.size) tray += (Number(held.has('ArrowRight')) - Number(held.has('ArrowLeft'))) * 620 * dt;
  tray = Math.min(Math.max(tray, TRAY / 2), width() - TRAY / 2);

  wait -= dt;
  if (wait <= 0) {
    wait = Math.max(0.42, 1.15 - caught * 0.025);
    drops.push({
      x: ICON / 2 + Math.random() * (width() - ICON),
      y: -ICON,
      speed: 150 + caught * 7 + Math.random() * 60,
      turn: (Math.random() - 0.5) * 0.6,
      img: icons[Math.floor(Math.random() * icons.length)],
    });
  }
  drops = drops.filter((d) => {
    d.y += d.speed * dt;
    const line = height() - 34 - ICON / 2;
    if (d.y >= line && d.y < line + 26 && Math.abs(d.x - tray) < (TRAY + ICON) / 2 - 8) {
      caught++;
      score.textContent = String(caught);
      return false;
    }
    if (d.y < height() + ICON) return true;
    missed++;
    return false;
  });
  draw();
  if (missed >= 3) return stop();
  requestAnimationFrame(frame);
}

function stop() {
  running = false;
  start.textContent = czech ? start.dataset.againCs! : start.dataset.again!;
  start.hidden = false;
  start.focus();
}

start.addEventListener('click', () => {
  drops = [];
  caught = missed = wait = 0;
  score.textContent = '0';
  start.hidden = true;
  running = true;
  last = performance.now();
  requestAnimationFrame(frame);
});
game.addEventListener('pointermove', (e) => (tray = e.clientX - canvas.getBoundingClientRect().left));
game.addEventListener('pointerdown', (e) => (tray = e.clientX - canvas.getBoundingClientRect().left));
addEventListener('keydown', (e) => {
  if (!running || !e.key.startsWith('Arrow')) return;
  held.add(e.key);
  e.preventDefault();
});
addEventListener('keyup', (e) => held.delete(e.key));
new ResizeObserver(() => {
  resize();
  draw();
}).observe(canvas);
