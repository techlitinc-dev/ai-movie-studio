import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OPENAI_API_KEY_STORAGE_KEY,
  OPENAI_GPT_IMAGE_26_PRICES,
  OPENAI_IMAGE_PROMPT_MAX_CHARS,
  editImageWithOpenAiGptImage,
  generateImageWithOpenAiGptImage,
  normalizeOpenAiImagePrompt,
  openAiGptImageUsageModel,
  openAiImageSize,
} from './openAiImageService.ts';

const useOpenAiTestEnvironment = (t: any, responseBody: unknown, capture: { url?: string; init?: RequestInit }) => {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key: string) => key === OPENAI_API_KEY_STORAGE_KEY ? 'sk-test' : null },
  });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: ' electron/test' } });
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    capture.url = String(input);
    capture.init = init;
    return new Response(JSON.stringify(responseBody), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalLocalStorage) Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
    else delete (globalThis as any).localStorage;
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
    else delete (globalThis as any).navigator;
  });
};

test('GPT Image 2.6 uses the direct OpenAI generation endpoint and selected quality', async (t) => {
  const capture: { url?: string; init?: RequestInit } = {};
  useOpenAiTestEnvironment(t, { data: [{ b64_json: 'aGVsbG8=' }] }, capture);

  const item = await generateImageWithOpenAiGptImage('A cinematic poster', {
    version: '2.6',
    variant: 'sunburst',
    quality: 'max',
    aspectRatio: '16:9',
    reasoningEffort: 'high',
  });

  assert.equal(capture.url, 'https://api.openai.com/v1/images/generations');
  const body = JSON.parse(String(capture.init?.body));
  assert.equal(body.model, 'gpt-image-2.6-sunburst');
  assert.equal(body.n, 1);
  assert.equal(typeof body.n, 'number');
  assert.equal(body.quality, 'max');
  assert.equal(body.size, '1536x1024');
  assert.equal(body.reasoning_effort, 'high');
  assert.equal((capture.init?.headers as Headers).get('Authorization'), 'Bearer sk-test');
  assert.equal(item.url, 'data:image/png;base64,aGVsbG8=');
  assert.equal(item.generatedBy, 'GPT Image 2.6 Sunburst · OpenAI');
});

test('GPT Image edits use multipart images and a mask on the OpenAI edits endpoint', async (t) => {
  const capture: { url?: string; init?: RequestInit } = {};
  useOpenAiTestEnvironment(t, { data: [{ url: 'https://images.example/edited.png' }] }, capture);

  const items = await editImageWithOpenAiGptImage('Replace the sign', { base64: 'aW1hZ2U=', mimeType: 'image/png' }, {
    version: '2.6',
    variant: 'flare',
    quality: 'xhigh',
    mask: { base64: 'bWFzaw==', mimeType: 'image/png' },
  });

  assert.equal(capture.url, 'https://api.openai.com/v1/images/edits');
  const body = capture.init?.body;
  assert.equal(body instanceof FormData, true);
  const form = body as FormData;
  assert.equal(form.get('model'), 'gpt-image-2.6-flare');
  assert.equal(form.get('n'), '1');
  assert.equal(form.get('quality'), 'xhigh');
  assert.equal((form.get('image[]') as File).name, 'reference-1.png');
  assert.equal((form.get('mask') as File).name, 'mask.png');
  assert.equal(items[0].url, 'https://images.example/edited.png');
});

test('GPT Image prompts are bounded before reaching the API', async (t) => {
  const capture: { url?: string; init?: RequestInit } = {};
  useOpenAiTestEnvironment(t, { data: [{ b64_json: 'aGVsbG8=' }] }, capture);

  await generateImageWithOpenAiGptImage(`  A cinematic poster\n${'detail '.repeat(2000)}`, { numOutputs: 1 });
  const body = JSON.parse(String(capture.init?.body));
  assert.equal(body.prompt.length, OPENAI_IMAGE_PROMPT_MAX_CHARS);
  assert.equal(normalizeOpenAiImagePrompt('  short\nprompt  ').length, 'short prompt'.length);
});

test('2.6 quality prices and usage model keys match the billing tiers', () => {
  assert.deepEqual(OPENAI_GPT_IMAGE_26_PRICES, { medium: 0.043, high: 0.053, xhigh: 0.094, max: 0.211 });
  assert.equal(openAiGptImageUsageModel('2.6', 'flare', 'high'), 'gpt-image-2.6-flare:high');
  assert.equal(openAiGptImageUsageModel('2.6', 'sunburst', 'medium'), 'gpt-image-2.6-sunburst:medium');
  assert.equal(openAiImageSize('1:1'), '1024x1024');
  assert.equal(openAiImageSize('9:16'), '1024x1536');
});
