'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function run(program, args, maxBuffer = 1024 * 1024) {
  const result = spawnSync(program, args, { maxBuffer, windowsHide: true });
  if (result.error) throw new Error(`Could not run ${program}: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`${program} failed: ${result.stderr.toString('utf8').trim()}`);
  }
  return result.stdout;
}

function alphaStats(rgba, width, height) {
  if (rgba.length !== width * height * 4) throw new Error('Unexpected decoded image size.');
  let transparent = 0;
  let translucent = 0;
  let opaque = 0;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] === 0) transparent += 1;
    else if (rgba[i] === 255) opaque += 1;
    else translucent += 1;
  }
  return { transparent, translucent, opaque };
}

function createPreviews(outputDir, previewDir) {
  const collection = JSON.parse(fs.readFileSync(path.join(outputDir, 'collection.json'), 'utf8'));
  if (!Array.isArray(collection.outcomes) || collection.outcomes.some((outcome) => !outcome)) {
    throw new Error('Invalid collection outcomes.');
  }
  const completed = collection.outcomes.filter((outcome) => outcome.status === 'completed');
  if (!completed.length || completed.some((outcome) =>
    typeof outcome.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(outcome.id)) ||
    new Set(completed.map((outcome) => outcome.id)).size !== completed.length) {
    throw new Error('Collection needs unique, valid completed image IDs.');
  }

  fs.mkdirSync(previewDir, { mode: 0o700 });
  const images = [];
  for (const { id } of completed) {
    const source = path.join(outputDir, `${id}.webp`);
    const probe = JSON.parse(run('ffprobe', [
      '-v', 'error', '-select_streams', 'v:0', '-show_entries',
      'stream=width,height,pix_fmt', '-of', 'json', source,
    ]).toString('utf8'));
    const stream = probe.streams?.[0];
    if (!stream || !Number.isInteger(stream.width) || !Number.isInteger(stream.height) ||
        stream.width < 1 || stream.height < 1 || stream.width * stream.height > 10000000) {
      throw new Error(`Invalid image dimensions for ${id}.`);
    }
    const { width, height } = stream;
    const rgba = run('ffmpeg', [
      '-v', 'error', '-i', source, '-frames:v', '1',
      '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1',
    ], width * height * 4 + 1024 * 1024);
    const alpha = alphaStats(rgba, width, height);
    for (const color of ['white', 'black']) {
      run('ffmpeg', [
        '-v', 'error', '-n', '-f', 'lavfi', '-i', `color=c=${color}:s=${width}x${height}`,
        '-i', source, '-filter_complex', '[0:v][1:v]overlay=format=auto',
        '-frames:v', '1', '-update', '1', path.join(previewDir, `${id}-${color}.png`),
      ]);
    }
    images.push({ id, width, height, pixel_format: stream.pix_fmt, alpha });
  }
  const report = {
    images,
    skipped: collection.outcomes.filter((outcome) => outcome.status !== 'completed')
      .map(({ id, status }) => ({ id, status })),
    note: 'Inspect both composites and source evidence. Alpha counts do not establish a clean silhouette or identify a species.',
  };
  fs.writeFileSync(path.join(previewDir, 'alpha-report.json'), JSON.stringify(report, null, 2), {
    flag: 'wx', mode: 0o600,
  });
  console.log(`Created white/black previews for ${images.length} images; ${report.skipped.length} not completed. Independent visual review is required.`);
  return report;
}

if (require.main === module) {
  try {
    if (process.argv.length !== 4) {
      throw new Error('Usage: node scripts\\bee_sticker_review.cjs OUTPUT_DIRECTORY NEW_PREVIEW_DIRECTORY');
    }
    createPreviews(path.resolve(process.argv[2]), path.resolve(process.argv[3]));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { alphaStats, createPreviews };
