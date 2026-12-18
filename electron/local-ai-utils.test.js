const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const {
  isAllowedLocalUrl,
  isAllowedLlmBridgeUrl,
  isBinaryContentType,
  buildMultipartBody,
  isAllowedKimiUrl,
  parseKimiKeyFile,
  isAllowedDownloadUrl,
  shouldSendHfToken,
  resolveInsideRoot,
  parseNdjsonChunk,
  totalFromHeaders,
} = require('./local-ai-utils');

test('only local and LAN servers are reachable through the bridge', () => {
  assert.equal(isAllowedLocalUrl('http://localhost:11434/api/tags'), true);
  assert.equal(isAllowedLocalUrl('http://127.0.0.1:1234/v1/models'), true);
  assert.equal(isAllowedLocalUrl('http://[::1]:8188/prompt'), true);
  assert.equal(isAllowedLocalUrl('http://192.168.1.20:11434/api/chat'), true);
  assert.equal(isAllowedLocalUrl('http://studio.local:7860/sdapi/v1/txt2img'), true);
  assert.equal(isAllowedLocalUrl('http://172.32.0.1/'), false);
  assert.equal(isAllowedLocalUrl('https://api.openai.com/v1/chat/completions'), false);
  assert.equal(isAllowedLocalUrl('file:///etc/passwd'), false);
  assert.equal(isAllowedLocalUrl('not a url'), false);
});

test('Kimi credentials are read from key.txt without accepting other hosts', () => {
  assert.deepEqual(parseKimiKeyFile('api-url : https://api.kimi.ai/coding/v1\n\nkey : test-secret\n'), {
    baseUrl: 'https://api.kimi.ai/coding/v1',
    apiKey: 'test-secret',
  });
  assert.equal(isAllowedKimiUrl('https://api.kimi.ai/coding/v1/chat/completions'), true);
  assert.equal(isAllowedKimiUrl('https://api.kimi.com/coding/v1/models'), true);
  assert.equal(isAllowedKimiUrl('http://api.kimi.ai/coding/v1/models'), false);
  assert.equal(isAllowedKimiUrl('https://api.kimi.ai.evil.example/coding/v1/models'), false);
  assert.throws(() => parseKimiKeyFile('api-url: https://example.com/v1\nkey: test-secret'));
  assert.throws(() => parseKimiKeyFile('api-url: https://api.kimi.ai/coding/v1'));
});

test('downloads start at a model hub over https', () => {
  assert.equal(isAllowedDownloadUrl('https://huggingface.co/Comfy-Org/Qwen-Image-2.1/resolve/main/vae/qwen_image_2.1_vae_bf16.safetensors'), true);
  assert.equal(isAllowedDownloadUrl('https://cdn-lfs.hf.co/x'), true);
  assert.equal(isAllowedDownloadUrl('http://huggingface.co/x'), false);
  assert.equal(isAllowedDownloadUrl('https://evil-huggingface.co/x'), false);
  assert.equal(isAllowedDownloadUrl('https://example.com/model.safetensors'), false);
});

test('the Hugging Face token is not sent to CDNs', () => {
  assert.equal(shouldSendHfToken('https://huggingface.co/a/b/resolve/main/c'), true);
  assert.equal(shouldSendHfToken('https://cas-bridge.xethub.hf.co/x'), false);
  assert.equal(shouldSendHfToken('https://cdn-lfs.huggingface.co/x'), false);
});

test('model files stay inside the models folder', () => {
  const root = path.resolve('/tmp/models');
  assert.equal(resolveInsideRoot(root, 'vae/flux2-vae.safetensors'), path.join(root, 'vae', 'flux2-vae.safetensors'));
  assert.throws(() => resolveInsideRoot(root, '../outside.safetensors'));
  assert.throws(() => resolveInsideRoot(root, '/etc/passwd'));
  assert.throws(() => resolveInsideRoot('', 'a'));
});

test('NDJSON chunks keep a partial last line for the next chunk', () => {
  const first = parseNdjsonChunk('{"status":"pulling"}\n{"status":"downl');
  assert.deepEqual(first.items, [{ status: 'pulling' }]);
  assert.equal(first.rest, '{"status":"downl');
  const second = parseNdjsonChunk(`${first.rest}oading","completed":5}\nnot json\n`);
  assert.deepEqual(second.items, [{ status: 'downloading', completed: 5 }]);
  assert.equal(second.rest, '');
});

test('total size comes from Content-Range when resuming', () => {
  assert.equal(totalFromHeaders({ 'content-range': 'bytes 100-999/1000', 'content-length': '900' }, 100), 1000);
  assert.equal(totalFromHeaders({ 'content-length': '500' }, 0), 500);
  assert.equal(totalFromHeaders({}, 0), 0);
});

test('isAllowedLlmBridgeUrl allows public https and local/LAN http while blocking metadata and public http', () => {
  assert.equal(isAllowedLlmBridgeUrl('https://api.openai.com/v1/chat/completions').ok, true);
  assert.equal(isAllowedLlmBridgeUrl('https://openrouter.ai/api/v1/chat/completions').ok, true);
  assert.equal(isAllowedLlmBridgeUrl('http://127.0.0.1:11434/v1/chat/completions').ok, true);
  assert.equal(isAllowedLlmBridgeUrl('http://localhost:1234/v1/models').ok, true);
  assert.equal(isAllowedLlmBridgeUrl('http://192.168.1.50:8000/v1/models').ok, true);

  assert.equal(isAllowedLlmBridgeUrl('http://api.example.com/v1/chat/completions').ok, false);
  assert.equal(isAllowedLlmBridgeUrl('http://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(isAllowedLlmBridgeUrl('https://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(isAllowedLlmBridgeUrl('http://metadata.google.internal/computeMetadata/v1').ok, false);
  assert.equal(isAllowedLlmBridgeUrl('http://[::ffff:169.254.169.254]/').ok, false);
  assert.equal(isAllowedLlmBridgeUrl('file:///etc/passwd').ok, false);
  assert.equal(isAllowedLlmBridgeUrl('ftp://example.com/file').ok, false);
});

test('isBinaryContentType covers image, audio, video, octet-stream, and pdf', () => {
  assert.equal(isBinaryContentType('audio/mpeg'), true);
  assert.equal(isBinaryContentType('audio/wav'), true);
  assert.equal(isBinaryContentType('video/mp4'), true);
  assert.equal(isBinaryContentType('image/png'), true);
  assert.equal(isBinaryContentType('application/pdf'), true);
  assert.equal(isBinaryContentType('application/octet-stream'), true);
  assert.equal(isBinaryContentType('application/json'), false);
  assert.equal(isBinaryContentType('text/event-stream'), false);
});

test('buildMultipartBody preserves exact binary bytes and valid boundary framing', () => {
  const binaryBytes = Buffer.from([0x00, 0xff, 0x0d, 0x0a, 0x89, 0x50, 0x4e, 0x47]);
  const built = buildMultipartBody(
    {
      fields: { model: 'whisper-1', response_format: 'verbose_json' },
      files: [{ field: 'file', filename: 'speech.wav', contentType: 'audio/wav', base64: binaryBytes.toString('base64') }],
    },
    'TESTBOUNDARY123',
  );
  assert.equal(built.contentType, 'multipart/form-data; boundary=TESTBOUNDARY123');
  assert.ok(built.buffer.includes(binaryBytes), 'binary byte sequence must survive intact');
  const text = built.buffer.toString('latin1');
  assert.ok(text.includes('name="model"'));
  assert.ok(text.includes('whisper-1'));
  assert.ok(text.includes('filename="speech.wav"'));
  assert.ok(text.includes('Content-Type: audio/wav'));
  assert.ok(text.endsWith('--TESTBOUNDARY123--\r\n'));
});
