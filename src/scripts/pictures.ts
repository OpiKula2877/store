// Pictures are made smaller in the browser, so the server gets only what the store needs.
const canvasBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality));

async function draw(file: Blob, size: (w: number, h: number) => { w: number; h: number; square?: boolean }) {
  const picture = await createImageBitmap(file);
  const { w, h, square } = size(picture.width, picture.height);
  const canvas = document.createElement('canvas');
  canvas.width = square ? Math.max(w, h) : w;
  canvas.height = square ? Math.max(w, h) : h;
  const pen = canvas.getContext('2d', { willReadFrequently: true })!;
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(picture, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
  picture.close();
  return { canvas, pen };
}

/** A square icon of at most 512 pixels and the colour that stands out in it the most. */
export async function makeIcon(file: Blob) {
  const { canvas, pen } = await draw(file, (w, h) => {
    const by = Math.min(1, 512 / Math.max(w, h));
    return { w: Math.round(w * by), h: Math.round(h * by), square: true };
  });
  const blob = (await canvasBlob(canvas, 'image/png'))!;
  return { blob: blob.size < 950_000 ? blob : (await canvasBlob(canvas, 'image/webp', 0.9))!, color: mainColor(pen, canvas.width) };
}

export async function makeShot(file: Blob) {
  const { canvas } = await draw(file, (w, h) => {
    const by = Math.min(1, 1920 / Math.max(w, h));
    return { w: Math.round(w * by), h: Math.round(h * by) };
  });
  for (const quality of [0.88, 0.75, 0.55]) {
    let blob = await canvasBlob(canvas, 'image/webp', quality);
    // Safari can't write WebP and gives a PNG instead.
    if (blob?.type !== 'image/webp') blob = await canvasBlob(canvas, 'image/jpeg', quality);
    if (blob && blob.size < 1_900_000) return blob;
  }
  throw new Error('too big');
}

function mainColor(pen: CanvasRenderingContext2D, size: number) {
  const { data } = pen.getImageData(0, 0, size, size);
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 16) {
    const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    if (a < 200 || max < 90 || (max - min) / max < 0.25) continue;
    // Counted by hue in steps of 20 degrees, so shades of one colour stay together.
    const turn = max === r ? (g - b) / (max - min) : max === g ? 2 + (b - r) / (max - min) : 4 + (r - g) / (max - min);
    const key = Math.round(turn * 3 + 18) % 18;
    const bin = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    const weight = ((max - min) / 255) * (max / 255);
    bin.n += weight;
    bin.r += r * weight;
    bin.g += g * weight;
    bin.b += b * weight;
    bins.set(key, bin);
  }
  const top = [...bins.values()].sort((a, b) => b.n - a.n)[0];
  // Too little colour in a black and white icon
  if (!top || top.n < size * size * 0.002) return undefined;
  // The page is dark, so a dark colour would light up nothing.
  const lift = Math.max(1, 200 / (Math.max(top.r, top.g, top.b) / top.n));
  return `#${[top.r, top.g, top.b].map((c) => Math.min(255, Math.round((c / top.n) * lift)).toString(16).padStart(2, '0')).join('')}`;
}
