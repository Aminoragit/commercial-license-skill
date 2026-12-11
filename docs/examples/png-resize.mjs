import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FilterType, ImageMagick, MagickFormat, initializeImageMagick } from '@imagemagick/magick-wasm';
import { PNG } from 'pngjs';

const wasm = new URL('./node_modules/@imagemagick/magick-wasm/dist/x86/magick.wasm', import.meta.url);
await initializeImageMagick(fs.readFileSync(wasm));

function previousResize(source, width, height) {
  return ImageMagick.read(source, image => {
    image.resize(width, height, FilterType.Point);
    return image.write(MagickFormat.Png, data => Buffer.from(data));
  });
}

function replacementResize(source, width, height) {
  const image = PNG.sync.read(source);
  const result = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    const sourceY = Math.floor((y + 0.5) * image.height / height);
    for (let x = 0; x < width; x++) {
      const sourceX = Math.floor((x + 0.5) * image.width / width);
      const offset = (sourceY * image.width + sourceX) * 4;
      image.data.copy(result.data, (y * width + x) * 4, offset, offset + 4);
    }
  }
  return PNG.sync.write(result);
}

function comparePixels(label, pixels, from, to) {
  const source = new PNG({ width: from[0], height: from[1] });
  source.data = Buffer.from(pixels.flat());
  const encoded = PNG.sync.write(source);
  const baseline = PNG.sync.read(previousResize(encoded, ...to));
  const candidate = PNG.sync.read(replacementResize(encoded, ...to));

  assert.deepEqual([baseline.width, baseline.height], to);
  assert.deepEqual([candidate.width, candidate.height], to);
  assert.deepEqual(candidate.data, baseline.data);
  console.log(`${label}: ${candidate.data.length} RGBA bytes match`);
}

const red = [255, 0, 0, 255];
const green = [0, 255, 0, 255];
const blue = [0, 0, 255, 128];
const transparent = [0, 0, 0, 0];
comparePixels('Opaque PNG downsize', [red, red, green, green, red, red, green, green], [4, 2], [2, 1]);
comparePixels('Transparent PNG upscale', [red, green, blue, transparent], [2, 2], [4, 4]);

const corrupt = Buffer.from('invalid image');
assert.throws(() => previousResize(corrupt, 2, 2));
assert.throws(() => replacementResize(corrupt, 2, 2));
console.log('Both implementations reject invalid PNG input');
