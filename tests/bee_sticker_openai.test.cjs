'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { prepare, submit, collect, cost } = require('../scripts/bee_sticker_openai.cjs');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'everybee-pilot-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const webp = Buffer.from('RIFF0000WEBP', 'ascii');
  fs.writeFileSync(path.join(dir, 'reference.webp'), webp);
  const request = {
    id: 'bee-one',
    species: 'Example species',
    prompt: 'Female; sourced visible traits.',
    style_image: 'reference.webp',
    reference_image: 'reference.webp',
  };
  const manifest = path.join(dir, 'manifest.json');
  const writeManifest = (requests) => fs.writeFileSync(manifest, JSON.stringify({ requests }));
  return { dir, webp, request, manifest, writeManifest };
}

test('preflight validates the entire pilot and fixes image settings', (t) => {
  const f = fixture(t);
  f.writeManifest([f.request]);
  const [request] = prepare(f.manifest);
  assert.equal(request.body.model, 'gpt-image-2.5-sunburst');
  assert.equal(request.body.quality, 'high');
  assert.equal(request.body.background, 'transparent');
  assert.equal(request.body.output_format, 'webp');
  assert.equal(request.body.images.length, 2);
  const dryRun = spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'bee_sticker_openai.cjs'), f.manifest], {
    encoding: 'utf8',
    env: { ...process.env, OPENAI_API_KEY: '' },
  });
  assert.equal(dryRun.status, 0, dryRun.stderr);
  assert.match(dryRun.stdout, /Dry run only/);
  f.writeManifest(Array.from({ length: 11 }, (_, i) => ({ ...f.request, id: `bee-${i}` })));
  assert.throws(() => prepare(f.manifest), /1 to 10/);
  f.writeManifest([f.request, f.request]);
  assert.throws(() => prepare(f.manifest), /unique/);
});

test('submits one batch containing individual image edits', async (t) => {
  const f = fixture(t);
  f.writeManifest([f.request, { ...f.request, id: 'bee-two' }]);
  const requests = prepare(f.manifest);
  let calls = 0;
  const send = async (url, options) => {
    calls += 1;
    if (calls === 1) {
      assert.equal(url, 'https://api.openai.com/v1/files');
      assert.equal(options.body.get('purpose'), 'batch');
      const lines = (await options.body.get('file').text()).trim().split('\n').map(JSON.parse);
      assert.deepEqual(lines.map((line) => line.custom_id), ['bee-one', 'bee-two']);
      assert.equal(lines[0].url, '/v1/images/edits');
      assert.equal(lines[0].body.background, 'transparent');
      return { ok: true, json: async () => ({ id: 'file-123' }) };
    }
    assert.equal(url, 'https://api.openai.com/v1/batches');
    assert.deepEqual(JSON.parse(options.body), {
      input_file_id: 'file-123', endpoint: '/v1/images/edits', completion_window: '24h',
    });
    return { ok: true, json: async () => ({ id: 'batch_123' }) };
  };
  const output = path.join(f.dir, 'output');
  await submit(requests, output, 'test-key', send);
  assert.equal(calls, 2);
  const ledger = fs.readFileSync(path.join(output, 'ledger.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(ledger.map((entry) => entry.status), ['upload_started', 'batch_creation_started', 'submitted']);
  await assert.rejects(submit(requests, output, 'test-key', send), /EEXIST/);
  assert.equal(calls, 2);
});

test('collects out-of-order results and reports failed and missing requests', async (t) => {
  const f = fixture(t);
  const output = path.join(f.dir, 'output');
  fs.mkdirSync(output);
  fs.writeFileSync(path.join(output, 'batch.json'), JSON.stringify({
    id: 'batch_123', requests: [{ id: 'bee-one' }, { id: 'bee-two' }, { id: 'bee-three' }],
  }));
  const usage = { input_tokens_details: { text_tokens: 1000, image_tokens: 2000 }, output_tokens: 4000 };
  const send = async (url) => {
    if (url.endsWith('/batches/batch_123')) {
      return { ok: true, json: async () => ({ status: 'expired', output_file_id: 'file-out', error_file_id: 'file-err' }) };
    }
    const item = url.endsWith('/file-out/content')
      ? { custom_id: 'bee-two', response: { status_code: 200, body: { data: [{ b64_json: f.webp.toString('base64') }], usage } } }
      : { custom_id: 'bee-one', error: { code: 'batch_expired' }, response: null };
    return { ok: true, text: async () => `${JSON.stringify(item)}\n` };
  };
  const result = await collect(output, 'test-key', send);
  assert.deepEqual(result.outcomes.map((item) => [item.id, item.status]), [
    ['bee-two', 'completed'], ['bee-one', 'failed'], ['bee-three', 'missing'],
  ]);
  assert.equal(result.outcomes[0].estimated_usd, 0.0705);
  assert.deepEqual(fs.readFileSync(path.join(output, 'bee-two.webp')), f.webp);
  assert.deepEqual(await collect(output, 'test-key', () => { throw new Error('Unexpected request'); }), result);
  assert.equal(cost(null), null);
});

test('submission failures are recorded without retrying', async (t) => {
  const f = fixture(t);
  f.writeManifest([f.request]);
  const output = path.join(f.dir, 'output');
  let calls = 0;
  await assert.rejects(submit(prepare(f.manifest), output, 'test-key', async () => {
    calls += 1;
    return { ok: false, status: 429 };
  }), /Submission may have succeeded/);
  assert.equal(calls, 1);
  assert.match(fs.readFileSync(path.join(output, 'ledger.jsonl'), 'utf8'), /submission_failed_or_unknown/);
});
