export type Rgba = { data: Uint8ClampedArray; width: number; height };

const HARD = 38;
const SOFT = 78;
const HARD_SQ = HARD * HARD;
const SOFT_SQ = SOFT * SOFT;
const MAX_EDGE = 420;
const MAX_URL = 120_000;

export function hasTransparentBackground(pixels: Rgba) {
  const total = pixels.width * pixels.height;
  if (!total) return false;
  let clear = 0;
  for (let i = 3; i < pixels.data.length; i += 4) {
    if (pixels.data[i] < 20) clear += 1;
  }
  return clear / total > 0.02;
}

function colorDistanceSq(data: Uint8ClampedArray, index: number, red: number, green: number, blue: number) {
  const dr = data[index] - red;
  const dg = data[index + 1] - green;
  const db = data[index + 2] - blue;
  return dr * dr + dg * dg + db * db;
}

function median(values: number[]) {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function trimToSubject(pixels: Rgba): Rgba {
  const { data, width, height } = pixels;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (data[(y * width + x) * 4 + 3] <= 16) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return pixels;
  const pad = 8;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(width - 1, maxX + pad);
  maxY = Math.min(height - 1, maxY + pad);
  const nextWidth = maxX - minX + 1;
  const nextHeight = maxY - minY + 1;
  if (nextWidth === width && nextHeight === height) return pixels;
  const next = new Uint8ClampedArray(nextWidth * nextHeight * 4);
  for (let y = 0; y < nextHeight; y += 1) {
    const start = ((y + minY) * width + minX) * 4;
    next.set(data.subarray(start, start + nextWidth * 4), y * nextWidth * 4);
  }
  return { data: next, width: nextWidth, height: nextHeight };
}

// Removes only the backdrop connected to the photo edge. A subject that
// matches that backdrop, or a photo with no separable edge, is returned whole.
export function cutBackground(pixels: Rgba): { pixels: Rgba; cut: boolean } {
  if (hasTransparentBackground(pixels)) return { pixels, cut: false };
  const { data, width, height } = pixels;
  const total = width * height;
  if (!total) return { pixels, cut: false };

  const reds: number[] = [];
  const greens: number[] = [];
  const blues: number[] = [];
  const sample = (x: number, y: number) => {
    const index = (y * width + x) * 4;
    reds.push(data[index]);
    greens.push(data[index + 1]);
    blues.push(data[index + 2]);
  };
  for (let x = 0; x < width; x += 1) {
    sample(x, 0);
    if (height > 1) sample(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    sample(0, y);
    if (width > 1) sample(width - 1, y);
  }
  const backgroundRed = median(reds);
  const backgroundGreen = median(greens);
  const backgroundBlue = median(blues);

  const removed = new Uint8Array(total);
  const stack: number[] = [];
  const mark = (x: number, y: number) => {
    const pixel = y * width + x;
    if (removed[pixel]) return;
    if (colorDistanceSq(data, pixel * 4, backgroundRed, backgroundGreen, backgroundBlue) > HARD_SQ) return;
    removed[pixel] = 1;
    stack.push(pixel);
  };
  for (let x = 0; x < width; x += 1) {
    mark(x, 0);
    if (height > 1) mark(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    mark(0, y);
    if (width > 1) mark(width - 1, y);
  }
  while (stack.length) {
    const pixel = stack.pop() as number;
    const x = pixel % width;
    const y = (pixel - x) / width;
    if (x > 0) mark(x - 1, y);
    if (x + 1 < width) mark(x + 1, y);
    if (y > 0) mark(x, y - 1);
    if (y + 1 < height) mark(x, y + 1);
  }

  let removedCount = 0;
  for (let pixel = 0; pixel < total; pixel += 1) if (removed[pixel]) removedCount += 1;
  if (removedCount < total * 0.02 || removedCount > total * 0.92) return { pixels, cut: false };

  const out = new Uint8ClampedArray(data);
  for (let pixel = 0; pixel < total; pixel += 1) {
    const index = pixel * 4;
    if (removed[pixel]) {
      out[index + 3] = 0;
      continue;
    }
    const x = pixel % width;
    const y = (pixel - x) / width;
    const touchesRemoved = (x > 0 && removed[pixel - 1]) || (x + 1 < width && removed[pixel + 1]) || (y > 0 && removed[pixel - width]) || (y + 1 < height && removed[pixel + width]);
    if (!touchesRemoved) continue;
    const distanceSq = colorDistanceSq(out, index, backgroundRed, backgroundGreen, backgroundBlue);
    if (distanceSq >= SOFT_SQ) continue;
    const distance = Math.sqrt(distanceSq);
    const fade = (distance - HARD) / (SOFT - HARD);
    out[index + 3] = Math.max(0, Math.min(255, Math.round(255 * Math.max(0, fade))));
  }
  return { pixels: trimToSubject({ data: out, width, height }), cut: true };
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Use a PNG or JPG."));
    image.src = src;
  });
}

function readFile(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("That picture could not be read."));
    reader.readAsDataURL(file);
  });
}

function raster(image: HTMLImageElement, maxEdge: number): Rgba {
  const scale = Math.min(1, maxEdge / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot prepare pictures.");
  context.drawImage(image, 0, 0, width, height);
  const frame = context.getImageData(0, 0, width, height);
  return { data: frame.data, width, height };
}

function toPng(pixels: Rgba) {
  const canvas = document.createElement("canvas");
  canvas.width = pixels.width;
  canvas.height = pixels.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot prepare pictures.");
  const copy = new Uint8ClampedArray(pixels.data.byteLength);
  copy.set(pixels.data);
  context.putImageData(new ImageData(copy, pixels.width, pixels.height), 0, 0);
  return canvas.toDataURL("image/png");
}

export async function prepareProductImage(source: Blob | string, options?: { cut?: boolean }) {
  if (typeof source !== "string" && source.size > 12 * 1024 * 1024) {
    throw new Error("Use a picture smaller than 12 MB.");
  }
  const src = typeof source === "string" ? source : await readFile(source);
  const image = await loadImage(src);
  const wantCut = options?.cut !== false;
  let maxEdge = MAX_EDGE;
  let chosen: { image: string; original: string; cut: boolean; note: string } | null = null;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const frame = raster(image, maxEdge);
    const clear = hasTransparentBackground(frame);
    const result = wantCut && !clear ? cutBackground(frame) : { pixels: frame, cut: false };
    const encoded = toPng(result.pixels);
    const original = result.cut ? toPng(frame) : encoded;
    const note = clear
      ? "Background already clear."
      : result.cut
        ? "Background removed."
        : wantCut
          ? "The background could not be separated, so the photo was kept."
          : "Background kept.";
    chosen = { image: encoded, original, cut: result.cut, note };
    if (encoded.length <= MAX_URL && original.length <= MAX_URL) break;
    maxEdge = Math.round(maxEdge * 0.72);
  }

  return chosen as { image: string; original: string; cut: boolean; note: string };
}
