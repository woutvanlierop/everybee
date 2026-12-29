'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MODEL = 'gpt-image-2.5-sunburst';
const MAX_REQUESTS = 30;
const API_URL = 'https://api.openai.com/v1';
const ENDPOINT = '/v1/images/edits';
const STYLE_INSTRUCTIONS = [
  'Create one complete isolated bee sticker on a transparent background.',
  'The first image is a style reference only: match its illustration style and',
  'presentation, not its species markings or surroundings. The second image',
  'is a species reference: depict the bee, not its surroundings or specimen mount.',
  'Follow the supplied species traits and intended sex; preserve plausible insect anatomy.',
  'Keep the entire bee visible. Outside the bee use transparent alpha, not a scene,',
  'solid color, checkerboard, shadow, label, plant, prop or border.',
  'Preserve naturally translucent wings and fine hairs.',
].join(' ');

function imageDataUrl(filename) {
  if (!['.png', '.jpg', '.jpeg', '.webp'].includes(path.extname(filename).toLowerCase())) {
    throw new Error('Reference must have a PNG, JPEG or WebP extension.');
  }
  const bytes = fs.readFileSync(filename);
  if (bytes.length > 10 * 1024 * 1024) throw new Error('Reference image exceeds 10 MiB.');
  let mime;
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    mime = 'image/png';
  } else if (bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) {
    mime = 'image/jpeg';
  } else if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
    mime = 'image/webp';
  } else {
    throw new Error('Reference must be a PNG, JPEG or WebP image.');
  }
  return `data:${mime};base64,${bytes.toString('base64')}`;
}

function prepare(manifestPath) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!Array.isArray(manifest.requests) || manifest.requests.length < 1 || manifest.requests.length > MAX_REQUESTS) {
    throw new Error(`Manifest must contain 1 to ${MAX_REQUESTS} requests.`);
  }
  const ids = new Set();
  const base = path.dirname(path.resolve(manifestPath));
  return manifest.requests.map((request) => {
    if (!request || typeof request.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(request.id) || ids.has(request.id)) {
      throw new Error('Each request needs a unique lowercase, hyphenated id.');
    }
    ids.add(request.id);
    for (const field of ['species', 'prompt', 'style_image', 'reference_image']) {
      if (typeof request[field] !== 'string' || !request[field].trim()) {
        throw new Error(`Request ${request.id} needs a nonempty ${field}.`);
      }
    }
    const prompt = `${STYLE_INSTRUCTIONS}\nSpecies: ${request.species}\n${request.prompt}`;
    if (prompt.length > 32000) throw new Error(`Prompt for ${request.id} exceeds 32000 characters.`);
    return {
      id: request.id,
      species: request.species,
      body: {
        model: MODEL,
        prompt,
        images: [
          { image_url: imageDataUrl(path.resolve(base, request.style_image)) },
          { image_url: imageDataUrl(path.resolve(base, request.reference_image)) },
        ],
        quality: 'high',
        size: '1024x1024',
        background: 'transparent',
        output_format: 'webp',
        n: 1,
        store: false,
      },
    };
  });
}

function cost(usage) {
  const details = usage && usage.input_tokens_details;
  if (!details || !Number.isFinite(details.text_tokens) ||
      !Number.isFinite(details.image_tokens) || !Number.isFinite(usage.output_tokens) ||
      details.text_tokens < 0 || details.image_tokens < 0 || usage.output_tokens < 0) return null;
  return (details.text_tokens * 2.5 + details.image_tokens * 4 + usage.output_tokens * 15) / 1e6;
}

function append(ledger, record) {
  fs.appendFileSync(ledger, `${JSON.stringify(record)}\n`, { encoding: 'utf8', mode: 0o600 });
}

function requireKey(apiKey) {
  if (!apiKey || !apiKey.trim()) throw new Error('Set OPENAI_API_KEY in the process environment.');
}

async function requestApi(route, apiKey, options = {}, send = fetch) {
  const response = await send(`${API_URL}${route}`, {
    ...options,
    headers: { Authorization: `Bearer ${apiKey}`, ...options.headers },
    signal: AbortSignal.timeout(120000),
  });
  if (!response.ok) throw new Error(`OpenAI returned HTTP ${response.status}.`);
  return response;
}

async function submit(requests, outputDir, apiKey, send = fetch) {
  requireKey(apiKey);
  const jsonl = requests.map((request) => JSON.stringify({
    custom_id: request.id, method: 'POST', url: ENDPOINT, body: request.body,
  })).join('\n') + '\n';
  if (Buffer.byteLength(jsonl) > 200 * 1000 * 1000) throw new Error('Batch input exceeds the 200 MB limit.');
  fs.mkdirSync(outputDir, { mode: 0o700 });
  const ledger = path.join(outputDir, 'ledger.jsonl');
  append(ledger, { status: 'upload_started', model: MODEL, requests: requests.map(({ id, species }) => ({ id, species })) });
  try {
    const form = new FormData();
    form.append('purpose', 'batch');
    form.append('file', new Blob([jsonl], { type: 'application/jsonl' }), 'bee-stickers.jsonl');
    const uploaded = await (await requestApi('/files', apiKey, { method: 'POST', body: form }, send)).json();
    if (typeof uploaded.id !== 'string' || !uploaded.id) throw new Error('OpenAI returned no input file ID.');
    append(ledger, { status: 'batch_creation_started', input_file_id: uploaded.id });
    const batch = await (await requestApi('/batches', apiKey, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input_file_id: uploaded.id, endpoint: ENDPOINT, completion_window: '24h' }),
    }, send)).json();
    if (typeof batch.id !== 'string' || !batch.id) throw new Error('OpenAI returned no batch ID.');
    fs.writeFileSync(path.join(outputDir, 'batch.json'), JSON.stringify({
      id: batch.id, requests: requests.map(({ id, species }) => ({ id, species })),
    }), { flag: 'wx', mode: 0o600 });
    append(ledger, { status: 'submitted', batch_id: batch.id });
    console.log(`Batch ${batch.id} submitted. Check status and collect results later.`);
  } catch (error) {
    append(ledger, { status: 'submission_failed_or_unknown', message: error.message });
    throw new Error(`${error.message} Submission may have succeeded; check OpenAI batches and billing before doing anything else.`);
  }
}

function saveOnce(filename, contents) {
  try {
    fs.writeFileSync(filename, contents, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST' || !fs.readFileSync(filename).equals(Buffer.from(contents))) throw error;
  }
}

async function collect(outputDir, apiKey, send = fetch) {
  requireKey(apiKey);
  const state = JSON.parse(fs.readFileSync(path.join(outputDir, 'batch.json'), 'utf8'));
  if (typeof state.id !== 'string' || !/^batch_[a-zA-Z0-9_-]+$/.test(state.id) ||
      !Array.isArray(state.requests) || state.requests.length < 1 || state.requests.length > MAX_REQUESTS ||
      state.requests.some((r) => !r || typeof r.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(r.id)) ||
      new Set(state.requests.map((r) => r.id)).size !== state.requests.length) {
    throw new Error('Invalid batch state.');
  }
  const summaryPath = path.join(outputDir, 'collection.json');
  if (fs.existsSync(summaryPath)) {
    console.log('Batch results were already collected. Inspect collection.json and the ledger.');
    return JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
  }
  const batch = await (await requestApi(`/batches/${encodeURIComponent(state.id)}`, apiKey, {}, send)).json();
  if (!['completed', 'expired', 'cancelled', 'failed'].includes(batch.status)) {
    console.log(`Batch status: ${batch.status}. No results collected yet.`);
    return null;
  }
  const known = new Set(state.requests.map((r) => r.id));
  const seen = new Set();
  const outcomes = [];
  for (const [kind, fileId] of [['output', batch.output_file_id], ['error', batch.error_file_id]]) {
    if (!fileId) continue;
    const text = await (await requestApi(`/files/${encodeURIComponent(fileId)}/content`, apiKey, {}, send)).text();
    saveOnce(path.join(outputDir, `${kind}.jsonl`), text);
    for (const line of text.split(/\r?\n/).filter(Boolean)) {
      const item = JSON.parse(line);
      if (!known.has(item.custom_id) || seen.has(item.custom_id)) throw new Error('Unexpected or duplicate batch result ID.');
      seen.add(item.custom_id);
      const response = item.response;
      if (item.error || !response || response.status_code !== 200) {
        outcomes.push({ id: item.custom_id, status: 'failed', error: item.error?.code ?? `HTTP ${response?.status_code ?? 'unknown'}` });
        continue;
      }
      const body = response.body;
      const encoded = body?.data?.[0]?.b64_json;
      if (typeof encoded !== 'string' || !encoded) throw new Error(`Missing image for ${item.custom_id}.`);
      const image = Buffer.from(encoded, 'base64');
      if (image.toString('ascii', 0, 4) !== 'RIFF' || image.toString('ascii', 8, 12) !== 'WEBP') {
        throw new Error(`Invalid WebP for ${item.custom_id}.`);
      }
      const output = path.join(outputDir, `${item.custom_id}.webp`);
      saveOnce(output, image);
      outcomes.push({ id: item.custom_id, status: 'completed', output, usage: body.usage ?? null, estimated_usd: cost(body.usage) });
    }
  }
  for (const request of state.requests) {
    if (!seen.has(request.id)) outcomes.push({ id: request.id, status: 'missing' });
  }
  const result = { batch_id: state.id, status: batch.status, outcomes };
  fs.writeFileSync(summaryPath, JSON.stringify(result, null, 2), { flag: 'wx', mode: 0o600 });
  append(path.join(outputDir, 'ledger.jsonl'), { status: 'collected', outcomes });
  console.log(`Collected ${outcomes.filter((r) => r.status === 'completed').length} of ${state.requests.length} images. Check billing and collection.json.`);
  return result;
}

async function main(args) {
  if (args.length === 2 && args[0] === '--collect') {
    const result = await collect(path.resolve(args[1]), process.env.OPENAI_API_KEY);
    if (result && result.outcomes.some((outcome) => outcome.status !== 'completed')) {
      throw new Error('Batch has failed or missing images; inspect collection.json before deciding what to do.');
    }
    return;
  }
  if (args.length !== 1 && !(args.length === 3 && args[1] === '--submit')) {
    throw new Error('Usage: node scripts\\bee_sticker_openai.cjs MANIFEST [--submit NEW_OUTPUT_DIRECTORY] | --collect OUTPUT_DIRECTORY');
  }
  const requests = prepare(args[0]);
  console.log(`Plan: ${requests.length} batch request(s), ${MODEL}, high quality, transparent WebP, 1024x1024.`);
  for (const request of requests) console.log(`- ${request.id}: ${request.species}`);
  if (args.length === 1) {
    console.log('Dry run only. Review the manifest and references; no requests were sent.');
    return;
  }
  await submit(requests, path.resolve(args[2]), process.env.OPENAI_API_KEY);
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { prepare, submit, collect, cost };
