const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const Module = require('node:module');

// Stub electron module so we can test electron/local-ai.js handlers directly in Node.
const sentEvents = [];
const mockWindow = {
  isDestroyed: () => false,
  webContents: {
    send: (channel, payload) => sentEvents.push({ channel, payload }),
  },
};
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') {
    return {
      BrowserWindow: { getAllWindows: () => [mockWindow] },
      dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
      shell: { openPath: async () => '' },
    };
  }
  return origLoad.apply(this, arguments);
};

const localAi = require('./local-ai');

test('localAi bridge handles auth, binary audio, multipart, cancelRequest, and split UTF-8 SSE', async (t) => {
  const mp3Bytes = Buffer.from([0xff, 0xfb, 0x90, 0x00, 0x01, 0xfe, 0x80, 0x0d, 0x0a]);
  const receivedHeaders = [];
  let slowClosed = false;

  const server = http.createServer((req, res) => {
    receivedHeaders.push({ url: req.url, auth: req.headers.authorization, ct: req.headers['content-type'] });

    if (req.url === '/v1/audio/speech') {
      res.writeHead(200, { 'Content-Type': 'audio/mpeg' });
      res.end(mp3Bytes);
      return;
    }

    if (req.url === '/v1/audio/transcriptions') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('latin1');
        const hasFile = body.includes('filename="clip.wav"');
        const hasModel = body.includes('whisper-1');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: hasFile && hasModel, text: 'hello' }));
      });
      return;
    }

    if (req.url === '/v1/sse') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const text = 'data: {"text":"तुमने"}\n\n';
      const buf = Buffer.from(text, 'utf8');
      const mid = buf.indexOf(Buffer.from('तु', 'utf8')) + 1;
      res.write(buf.subarray(0, mid));
      setTimeout(() => {
        res.write(buf.subarray(mid));
        res.end();
      }, 15);
      return;
    }

    if (req.url === '/v1/slow') {
      req.on('close', () => {
        slowClosed = true;
      });
      // Intentionally keep open to test cancellation.
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}/v1`;
  t.after(() => new Promise((resolve) => server.close(resolve)));

  // Binary audio response survives intact as base64.
  const speechRes = await localAi.request({
    url: `${base}/audio/speech`,
    method: 'POST',
    headers: { Authorization: 'Bearer sk-test-secret-123' },
    body: { model: 'tts-1', input: 'hi', voice: 'alloy' },
    bridgePurpose: 'llm',
  });
  assert.equal(speechRes.ok, true);
  assert.equal(speechRes.contentType, 'audio/mpeg');
  assert.deepEqual(Buffer.from(speechRes.base64, 'base64'), mp3Bytes);
  assert.equal(receivedHeaders[0].auth, 'Bearer sk-test-secret-123');

  // Multipart upload reaches server intact.
  const sttRes = await localAi.request({
    url: `${base}/audio/transcriptions`,
    method: 'POST',
    bodyFormat: 'multipart',
    multipart: {
      fields: { model: 'whisper-1' },
      files: [{ field: 'file', filename: 'clip.wav', contentType: 'audio/wav', base64: Buffer.from([1, 2, 3, 4]).toString('base64') }],
    },
    bridgePurpose: 'llm',
  });
  assert.equal(sttRes.ok, true);
  assert.equal(JSON.parse(sttRes.body).ok, true);

  // Cancel in-flight slow request cleanly.
  const slowPromise = localAi.request({
    id: 'req-slow-1',
    url: `${base}/slow`,
    method: 'GET',
    timeoutMs: 10000,
    bridgePurpose: 'llm',
  });
  setTimeout(() => localAi.cancelRequest({ id: 'req-slow-1' }), 30);
  const slowRes = await slowPromise;
  assert.equal(slowRes.ok, false);
  assert.equal(slowRes.cancelled, true);
  assert.equal(localAi.activeRequests.size, 0);

  // SSE stream decodes split multibyte UTF-8 with zero U+FFFD.
  sentEvents.length = 0;
  const start = await localAi.streamSse({ id: 'sse-1', url: `${base}/sse`, method: 'GET', bridgePurpose: 'llm' });
  assert.equal(start.ok, true);
  await new Promise((resolve) => setTimeout(resolve, 100));
  const combined = sentEvents
    .filter((e) => e.channel === 'localAi:sseChunk' && e.payload.id === 'sse-1' && e.payload.chunk)
    .map((e) => e.payload.chunk)
    .join('');
  assert.ok(combined.includes('तुमने'));
  assert.equal(combined.includes('\uFFFD'), false);
  assert.ok(sentEvents.some((e) => e.payload.id === 'sse-1' && e.payload.done === true));
  assert.equal(slowClosed, true);
});
