import { describe, expect, it } from "vitest";
import { cutBackground, hasTransparentBackground, type Rgba } from "./productImage";

function solid(width: number, height: number, red: number, green: number, blue: number, alpha = 255): Rgba {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < data.length; index += 4) {
    data[index] = red;
    data[index + 1] = green;
    data[index + 2] = blue;
    data[index + 3] = alpha;
  }
  return { data, width, height };
}

function paint(pixels: Rgba, x: number, y: number, red: number, green: number, blue: number, alpha = 255) {
  const index = (y * pixels.width + x) * 4;
  pixels.data[index] = red;
  pixels.data[index + 1] = green;
  pixels.data[index + 2] = blue;
  pixels.data[index + 3] = alpha;
}

function pixel(pixels: Rgba, x: number, y: number) {
  const index = (y * pixels.width + x) * 4;
  return [pixels.data[index], pixels.data[index + 1], pixels.data[index + 2], pixels.data[index + 3]];
}

describe("cutBackground", () => {
  it("drops a white backdrop and keeps the product", () => {
    const photo = solid(12, 12, 255, 255, 255);
    for (let y = 4; y <= 7; y += 1) {
      for (let x = 4; x <= 7; x += 1) paint(photo, x, y, 180, 30, 30);
    }
    paint(photo, 4, 3, 230, 230, 230);

    const result = cutBackground(photo);

    expect(result.cut).toBe(true);
    expect(pixel(result.pixels, 0, 0)[3]).toBe(0);
    const subject = [...result.pixels.data].some((_, index) => index % 4 === 0 && result.pixels.data[index] === 180 && result.pixels.data[index + 3] === 255);
    expect(subject).toBe(true);
    const fringe = [...result.pixels.data].some((_, index) => index % 4 === 0 && result.pixels.data[index] === 230 && result.pixels.data[index + 3] > 0 && result.pixels.data[index + 3] < 80);
    expect(fringe).toBe(true);
  });

  it("leaves a picture whose background is already clear", () => {
    const cutout = solid(10, 10, 255, 255, 255, 0);
    for (let y = 3; y <= 6; y += 1) {
      for (let x = 3; x <= 6; x += 1) paint(cutout, x, y, 20, 80, 180);
    }

    expect(hasTransparentBackground(cutout)).toBe(true);
    const result = cutBackground(cutout);
    expect(result.cut).toBe(false);
    expect(result.pixels).toBe(cutout);
    expect(pixel(result.pixels, 4, 4)).toEqual([20, 80, 180, 255]);
  });

  it("keeps a photo when the subject fills the frame", () => {
    const photo = solid(8, 8, 180, 30, 30);
    const result = cutBackground(photo);
    expect(result.cut).toBe(false);
    expect(pixel(result.pixels, 0, 0)).toEqual([180, 30, 30, 255]);
  });
});
