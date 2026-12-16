import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RUNPOD_API_KEY_STORAGE_KEY,
  generateImageWithRunPodQwenImageEdit2511,
  generateImageWithRunPodZImageTurbo,
  runPodSizeForAspect,
} from './runpodImageService.ts';

const memoryStorage = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key: string) => memoryStorage.get(key) ?? null,
    setItem: (key: string, value: string) => { memoryStorage.set(key, value); },
    removeItem: (key: string) => { memoryStorage.delete(key); },
  },
  configurable: true,
});

const mockFetchSequence = (responses: Array<{ status?: number; body: unknown }>) => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const originalFetch = globalThis.fetch;
  let index = 0;
  Object.defineProperty(globalThis, 'fetch', {
    value: async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      const spec = responses[Math.min(index, responses.length - 1)];
      index += 1;
      return new Response(JSON.stringify(spec.body), {
        status: spec.status ?? 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
    configurable: true,
  });
  return {
    calls,
    restore: () => Object.defineProperty(globalThis, 'fetch', { value: originalFetch, configurable: true }),
  };
};

test('runPodSizeForAspect maps app ratios to RunPod size strings', () => {
  assert.equal(runPodSizeForAspect('16:9'), '1344*768');
  assert.equal(runPodSizeForAspect('9:16'), '768*1344');
  assert.equal(runPodSizeForAspect('1:1'), '1024*1024');
  assert.equal(runPodSizeForAspect('21:9'), '1536*640');
});

test('Z Image Turbo submits the requested payload and polls the RunPod job', async () => {
  memoryStorage.set(RUNPOD_API_KEY_STORAGE_KEY, 'test-runpod-key');
  const mock = mockFetchSequence([
    { body: { id: 'job-z', status: 'IN_QUEUE' } },
    { body: { status: 'COMPLETED', output: { images: ['https://cdn.runpod.ai/z.png'] } } },
  ]);
  try {
    const item = await generateImageWithRunPodZImageTurbo('A teddy bear in daylight', { aspectRatio: '16:9', seed: 7, strength: 0.7 });
    assert.equal(item.type, 'image');
    assert.match(item.url, /^blob:/);
    assert.equal(mock.calls.length, 3);
    assert.equal(mock.calls[0].url, 'https://api.runpod.ai/v2/z-image-turbo/run');
    assert.equal(mock.calls[1].url, 'https://api.runpod.ai/v2/z-image-turbo/status/job-z');
    assert.equal(mock.calls[0].init?.headers?.['Authorization'], 'Bearer test-runpod-key');
    assert.deepEqual(JSON.parse(String(mock.calls[0].init?.body)), {
      input: {
        prompt: 'A teddy bear in daylight',
        size: '1344*768',
        strength: 0.7,
        seed: 7,
        output_format: 'png',
        enable_safety_checker: true,
      },
    });
  } finally {
    mock.restore();
  }
});

test('Qwen Image Edit 2511 sends data-URI references and returns the completed image', async () => {
  memoryStorage.set(RUNPOD_API_KEY_STORAGE_KEY, 'test-runpod-key');
  const mock = mockFetchSequence([
    { body: { id: 'job-qwen', status: 'IN_QUEUE' } },
    { body: { status: 'COMPLETED', output: [{ url: 'https://cdn.runpod.ai/qwen.jpg' }] } },
  ]);
  try {
    const item = await generateImageWithRunPodQwenImageEdit2511('Relight the foreground character', [
      { base64: 'aW1hZ2U=', mimeType: 'image/png' },
    ], { aspectRatio: '9:16', outputFormat: 'jpeg' });
    assert.match(item.url, /^blob:/);
    const payload = JSON.parse(String(mock.calls[0].init?.body));
    assert.deepEqual(payload, {
      input: {
        enable_base64_output: false,
        enable_sync_mode: false,
        output_format: 'jpeg',
        prompt: 'Relight the foreground character',
        seed: -1,
        size: '768*1344',
        images: ['data:image/png;base64,aW1hZ2U='],
      },
    });
  } finally {
    mock.restore();
  }
});

test('Qwen Image Edit 2511 keeps the base image and first two additional references', async () => {
  memoryStorage.set(RUNPOD_API_KEY_STORAGE_KEY, 'test-runpod-key');
  const mock = mockFetchSequence([
    { body: { status: 'COMPLETED', output: { image_url: 'https://cdn.runpod.ai/qwen-limited.jpg' } } },
  ]);
  try {
    await generateImageWithRunPodQwenImageEdit2511('Combine the references', [
      { base64: 'YmFzZQ==', mimeType: 'image/png' },
      { base64: 'cmVmMQ==', mimeType: 'image/png' },
      { base64: 'cmVmMg==', mimeType: 'image/jpeg' },
      { base64: 'cmVmMw==', mimeType: 'image/png' },
    ]);
    const payload = JSON.parse(String(mock.calls[0].init?.body));
    assert.deepEqual(payload.input.images, [
      'data:image/png;base64,YmFzZQ==',
      'data:image/png;base64,cmVmMQ==',
      'data:image/jpeg;base64,cmVmMg==',
    ]);
  } finally {
    mock.restore();
  }
});

test('RunPod models fail clearly without an API key', async () => {
  memoryStorage.delete(RUNPOD_API_KEY_STORAGE_KEY);
  await assert.rejects(
    () => generateImageWithRunPodZImageTurbo('No key'),
    /RunPod API key/,
  );
});
