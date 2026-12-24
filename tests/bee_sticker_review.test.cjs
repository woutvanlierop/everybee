'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { alphaStats, createPreviews } = require('../scripts/bee_sticker_review.cjs');

test('alpha statistics use decoded alpha rather than hidden RGB', () => {
  const rgba = Buffer.from([190, 80, 20, 0, 30, 40, 50, 128, 10, 20, 30, 255]);
  assert.deepEqual(alphaStats(rgba, 3, 1), { transparent: 1, translucent: 1, opaque: 1 });
  assert.throws(() => alphaStats(rgba, 4, 1), /Unexpected decoded image size/);
});

test('previews composite transparent pixels and preserve source images', (t) => {
  if (spawnSync('ffmpeg', ['-version']).error || spawnSync('ffprobe', ['-version']).error) {
    t.skip('FFmpeg and ffprobe are required for image previews');
    return;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'everybee-review-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const output = path.join(dir, 'output');
  const preview = path.join(dir, 'preview');
  fs.mkdirSync(output);
  const rgba = Buffer.alloc(4 * 4 * 4);
  for (let i = 0; i < 16; i += 1) {
    rgba.set(i % 4 < 2 ? [80, 90, 100, 0] : [255, 0, 0, 255], i * 4);
  }
  const source = path.join(output, 'bee-one.webp');
  const encoded = spawnSync('ffmpeg', [
    '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', '4x4', '-i', 'pipe:0',
    '-frames:v', '1', '-c:v', 'libwebp', '-lossless', '1', source,
  ], { input: rgba });
  assert.equal(encoded.status, 0, encoded.stderr.toString());
  const original = fs.readFileSync(source);
  fs.writeFileSync(path.join(output, 'collection.json'), JSON.stringify({
    outcomes: [{ id: 'bee-one', status: 'completed' }, { id: 'bee-two', status: 'failed' }],
  }));
  const result = createPreviews(output, preview);
  assert.equal(result.images.length, 1);
  assert.deepEqual(result.skipped, [{ id: 'bee-two', status: 'failed' }]);
  assert.deepEqual([result.images[0].width, result.images[0].height], [4, 4]);
  assert.ok(result.images[0].alpha.transparent > 0);
  assert.deepEqual(fs.readFileSync(source), original);

  for (const color of ['white', 'black']) {
    const decoded = spawnSync('ffmpeg', [
      '-v', 'error', '-i', path.join(preview, `bee-one-${color}.png`),
      '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1',
    ]);
    assert.equal(decoded.status, 0, decoded.stderr.toString());
    const background = [...decoded.stdout.subarray(0, 3)];
    assert.ok(background.every((value) => color === 'white' ? value >= 250 : value <= 5));
    assert.ok(decoded.stdout[6] > 200);
  }
  assert.throws(() => createPreviews(output, preview), /EEXIST/);
});
