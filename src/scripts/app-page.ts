// Version pickers
const rows = document.querySelector<HTMLElement>('[data-rows]')!;

interface File {
  url: string;
  zip: boolean;
  size: string;
}
function fill(select: HTMLSelectElement) {
  const row = select.closest<HTMLElement>('[data-row]')!;
  const box = row.querySelector<HTMLElement>('[data-files]')!;
  const files: File[] = JSON.parse(select.selectedOptions[0].dataset.list!);
  box.replaceChildren(
    ...files.map((f, i) => {
      const a = document.createElement('a');
      a.className = `btn ${i ? 'btn-quiet' : 'btn-main'}`;
      a.href = f.url;
      a.dataset.platform = row.dataset.row;
      const size = document.createElement('small');
      size.textContent = f.size;
      a.append(i && f.zip ? box.dataset.zip! : box.dataset.label!, size);
      return a;
    }),
  );
}
rows.addEventListener('change', (e) => fill(e.target as HTMLSelectElement));

// ?v=1.2.0 opens the page with that version picked. Older links have a "v" in front of the number.
const wanted = new URLSearchParams(location.search).get('v')?.replace(/^v/, '');
if (wanted) {
  for (const select of rows.querySelectorAll('select')) {
    if (![...select.options].some((o) => o.value === wanted)) continue;
    select.value = wanted;
    fill(select);
  }
  const notes = document.getElementById(`v${wanted}`) as HTMLDetailsElement | null;
  if (notes) notes.open = true;
}

// Enlarged screenshots
const box = document.querySelector<HTMLDialogElement>('[data-lightbox]');
if (box) {
  const img = box.querySelector<HTMLImageElement>('[data-lightbox-img]')!;
  const shots = [...document.querySelectorAll<HTMLElement>('[data-shot]')];
  const pictures = shots.map((s) => s.querySelector('img')!);
  let at = 0;
  const show = (i: number) => {
    at = (i + shots.length) % shots.length;
    img.src = pictures[at].srcset.split(', ').at(-1)!.split(' ')[0] || pictures[at].src;
  };
  shots.forEach((shot, i) =>
    shot.addEventListener('click', () => {
      show(i);
      box.showModal();
    }),
  );
  box.addEventListener('click', (e) => {
    const step = (e.target as HTMLElement).closest<HTMLElement>('[data-lb]');
    if (step) show(at + Number(step.dataset.lb));
  });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') show(at - 1);
    if (e.key === 'ArrowRight') show(at + 1);
  });
}
