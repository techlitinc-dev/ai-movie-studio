import type { MediaItem } from '../types';
import { recordUsage } from '../utils/usageTracker.ts';
import { startTask } from './taskCenter.ts';

export const OPENAI_API_KEY_STORAGE_KEY = 'openai_api_key';
export const OPENAI_API_BASE_URL = 'https://api.openai.com/v1';
export const OPENAI_IMAGE_PROMPT_MAX_CHARS = 6000;

export type OpenAiGptImageVariant = 'flare' | 'sunburst';
export type OpenAiGptImageVersion = '2' | '2.5' | '2.6';
export type OpenAiGptImageQuality = 'auto' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export type OpenAiGptImage26Quality = Extract<OpenAiGptImageQuality, 'medium' | 'high' | 'xhigh' | 'max'>;
export type OpenAiGptImageReasoningEffort = 'low' | 'medium' | 'high';
export type OpenAiImagePayload = { base64: string; mimeType: string };

export const OPENAI_GPT_IMAGE_26_PRICES: Record<OpenAiGptImage26Quality, number> = {
  medium: 0.043,
  high: 0.053,
  xhigh: 0.094,
  max: 0.211,
};

export const OPENAI_GPT_IMAGE_26_QUALITY_LABELS: Record<OpenAiGptImage26Quality, string> = {
  medium: 'Medium',
  high: 'High',
  xhigh: 'X-High',
  max: 'Max',
};

export const resolveOpenAiGptImageModel = (version: OpenAiGptImageVersion, variant: OpenAiGptImageVariant = 'flare') =>
  version === '2' ? 'gpt-image-2' : `gpt-image-${version}-${variant}`;

export const openAiGptImageUsageModel = (
  version: OpenAiGptImageVersion,
  variant: OpenAiGptImageVariant,
  quality: OpenAiGptImageQuality,
) => {
  const model = resolveOpenAiGptImageModel(version, variant);
  return version === '2.6' ? `${model}:${quality}` : model;
};

export const openAiImageSize = (aspectRatio?: '16:9' | '9:16' | '1:1' | '4:3' | '3:4') => {
  if (aspectRatio === '1:1') return '1024x1024';
  if (aspectRatio === '9:16' || aspectRatio === '3:4') return '1024x1536';
  return '1536x1024';
};

type OpenAiImageOptions = {
  variant?: OpenAiGptImageVariant;
  version?: OpenAiGptImageVersion;
  reasoningEffort?: OpenAiGptImageReasoningEffort;
  aspectRatio?: '16:9' | '9:16' | '1:1' | '4:3' | '3:4';
  numOutputs?: number;
  quality?: OpenAiGptImageQuality;
  outputFormat?: 'jpeg' | 'png' | 'webp';
  background?: 'auto' | 'transparent' | 'opaque';
};

type OpenAiEditOptions = OpenAiImageOptions & {
  mask?: OpenAiImagePayload;
};

type ProxyMultipart = {
  fields: Record<string, string | number>;
  files: Array<{ field: string; name: string; contentType: string; base64: string }>;
};

const getOpenAiKey = () => {
  try { return localStorage.getItem(OPENAI_API_KEY_STORAGE_KEY); } catch { return null; }
};

const directUrl = (url: string) => {
  if (typeof navigator === 'undefined') return url;
  return navigator.userAgent.toLowerCase().includes(' electron/')
    ? url
    : `https://corsproxy.io/?${encodeURIComponent(url)}`;
};

const readError = async (response: Response) => {
  const text = await response.text().catch(() => response.statusText);
  try {
    const payload = JSON.parse(text) as { error?: { message?: string; code?: string } };
    if (payload.error?.message) return `${payload.error.code ? `${payload.error.code}: ` : ''}${payload.error.message}`;
  } catch {
    return text;
  }
  return text;
};

const openAiFetch = async (
  path: '/images/generations' | '/images/edits',
  input: {
    json?: Record<string, unknown>;
    form?: FormData;
    proxyMultipart?: ProxyMultipart;
  },
  usage: { model: string; kind: 'image' | 'edit'; units: number; note: string },
) => {
  const key = getOpenAiKey();
  const url = `${OPENAI_API_BASE_URL}${path}`;
  if (!key) {
    const { byokProxyJson, shouldUseByokProxy } = await import('./byokProxyClient.ts');
    if (shouldUseByokProxy('openai')) {
      return byokProxyJson<any>({
        provider: 'openai',
        url,
        method: 'POST',
        body: input.proxyMultipart ? { multipart: input.proxyMultipart } : input.json,
        usage: { kind: usage.kind, model: usage.model, units: usage.units },
        meta: { billable: true, note: usage.note },
        timeoutMs: 180000,
      });
    }
    throw new Error('OpenAI API key is missing. Add it in Settings → AI providers.');
  }

  const headers = new Headers({ Authorization: `Bearer ${key}`, Accept: 'application/json' });
  let body: BodyInit | undefined;
  if (input.form) {
    body = input.form;
  } else {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(input.json || {});
  }
  const response = await fetch(directUrl(url), { method: 'POST', headers, body });
  if (!response.ok) throw new Error(`OpenAI image API error (${response.status}): ${await readError(response)}`);
  return response.json();
};

const rawBase64 = (image: OpenAiImagePayload) => {
  if (!image.base64.startsWith('data:')) return image.base64;
  return image.base64.slice(image.base64.indexOf(',') + 1);
};

const blobFromBase64 = (image: OpenAiImagePayload) => {
  const binary = atob(rawBase64(image));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: image.mimeType || 'image/png' });
};

const extensionForMime = (mimeType: string) => mimeType.includes('jpeg') ? 'jpg' : mimeType.includes('webp') ? 'webp' : 'png';

const imageUrls = (payload: any, outputFormat: 'jpeg' | 'png' | 'webp'): string[] => {
  const entries = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload) ? payload : [];
  return entries.flatMap((entry: any) => {
    if (typeof entry?.url === 'string') return [entry.url];
    if (typeof entry?.b64_json === 'string') return [`data:image/${outputFormat === 'jpeg' ? 'jpeg' : outputFormat};base64,${entry.b64_json}`];
    return [];
  });
};

const mediaFromUrls = (
  urls: string[],
  input: {
    prompt: string;
    model: string;
    version: OpenAiGptImageVersion;
    variant: OpenAiGptImageVariant;
    outputFormat: 'jpeg' | 'png' | 'webp';
    mode: 't2i' | 'edit';
  },
): MediaItem[] => {
  const stamp = Date.now();
  const extension = input.outputFormat === 'jpeg' ? 'jpg' : input.outputFormat;
  const variantLabel = input.variant.charAt(0).toUpperCase() + input.variant.slice(1);
  return urls.map((url, index) => ({
    id: `openai-gpt-image-${input.version.replace('.', '')}-${input.variant}-${input.mode}-${stamp}-${index}`,
    name: `openai_gpt_image_${input.version.replace(/\W/g, '')}_${input.variant}_${input.prompt.slice(0, 16) || 'image'}_${index + 1}.${extension}`,
    type: 'image',
    url,
    source: 'generated',
    generatedBy: `GPT Image ${input.version} ${variantLabel} · OpenAI`,
    prompt: input.prompt,
  }));
};

export const normalizeOpenAiImagePrompt = (prompt: string) => {
  const normalized = prompt.replace(/\s+/g, ' ').trim();
  if (normalized.length <= OPENAI_IMAGE_PROMPT_MAX_CHARS) return normalized;
  return `${normalized.slice(0, OPENAI_IMAGE_PROMPT_MAX_CHARS - 1).trimEnd()}…`;
};

const baseFields = (
  prompt: string,
  model: string,
  opts?: OpenAiImageOptions,
): Record<string, string | number> => ({
  model,
  prompt: normalizeOpenAiImagePrompt(prompt),
  n: Math.max(1, Math.round(opts?.numOutputs || 1)),
  quality: opts?.quality || 'high',
  size: openAiImageSize(opts?.aspectRatio),
  output_format: opts?.outputFormat || 'png',
  ...(opts?.background ? { background: opts.background } : {}),
  ...(opts?.version === '2.6' && opts.reasoningEffort ? { reasoning_effort: opts.reasoningEffort } : {}),
});

export const generateImageWithOpenAiGptImage = async (
  prompt: string,
  opts?: OpenAiImageOptions,
): Promise<MediaItem> => {
  const version = opts?.version || '2.6';
  const variant = opts?.variant || 'flare';
  const model = resolveOpenAiGptImageModel(version, variant);
  const outputFormat = opts?.outputFormat || 'png';
  const quality = opts?.quality || 'high';
  const label = `GPT Image ${version} ${variant} · OpenAI`;
  const task = startTask({ label, kind: 'image', provider: 'openai', estimatedMs: 60000, message: 'Generating…' });
  try {
    const payload = await openAiFetch('/images/generations', {
      json: baseFields(prompt, model, { ...opts, version }),
    }, {
      model: openAiGptImageUsageModel(version, variant, quality),
      kind: 'image',
      units: Math.max(1, Math.round(opts?.numOutputs || 1)),
      note: `${label} text-to-image · ${quality}`,
    });
    const urls = Array.from(new Set(imageUrls(payload, outputFormat)));
    if (urls.length === 0) throw new Error(`${label} returned no images.`);
    const [item] = mediaFromUrls(urls, { prompt, model, version, variant, outputFormat, mode: 't2i' });
    task.complete();
    recordUsage({
      provider: 'openai',
      model: openAiGptImageUsageModel(version, variant, quality),
      kind: 'image',
      units: urls.length,
      unitLabel: 'image',
      note: `${label} text-to-image · ${quality}`,
    });
    return item;
  } catch (error) {
    task.fail(error);
    throw error;
  }
};

export const editImageWithOpenAiGptImage = async (
  prompt: string,
  image: OpenAiImagePayload | OpenAiImagePayload[],
  opts?: OpenAiEditOptions,
): Promise<MediaItem[]> => {
  const version = opts?.version || '2.6';
  const variant = opts?.variant || 'flare';
  const model = resolveOpenAiGptImageModel(version, variant);
  const outputFormat = opts?.outputFormat || 'png';
  const quality = opts?.quality || 'high';
  const images = (Array.isArray(image) ? image : [image]).filter((item) => Boolean(item?.base64)).slice(0, 16);
  if (images.length === 0) throw new Error(`GPT Image ${version} Edit requires at least one reference image.`);
  const label = `GPT Image ${version} ${variant} Edit · OpenAI`;
  const task = startTask({ label, kind: 'image', provider: 'openai', estimatedMs: 75000, message: 'Editing…' });
  try {
    const fields = baseFields(prompt, model, { ...opts, version });
    const form = new FormData();
    Object.entries(fields).forEach(([key, value]) => form.append(key, String(value)));
    const proxyMultipart: ProxyMultipart = { fields, files: [] };
    images.forEach((item, index) => {
      const name = `reference-${index + 1}.${extensionForMime(item.mimeType)}`;
      form.append('image[]', blobFromBase64(item), name);
      proxyMultipart.files.push({ field: 'image[]', name, contentType: item.mimeType || 'image/png', base64: rawBase64(item) });
    });
    if (opts?.mask) {
      const name = `mask.${extensionForMime(opts.mask.mimeType)}`;
      form.append('mask', blobFromBase64(opts.mask), name);
      proxyMultipart.files.push({ field: 'mask', name, contentType: opts.mask.mimeType || 'image/png', base64: rawBase64(opts.mask) });
    }
    const payload = await openAiFetch('/images/edits', { form, proxyMultipart }, {
      model: openAiGptImageUsageModel(version, variant, quality),
      kind: 'edit',
      units: Math.max(1, Math.round(opts?.numOutputs || 1)),
      note: `${label} · ${quality}`,
    });
    const urls = Array.from(new Set(imageUrls(payload, outputFormat)));
    if (urls.length === 0) throw new Error(`${label} returned no images.`);
    task.complete();
    recordUsage({
      provider: 'openai',
      model: openAiGptImageUsageModel(version, variant, quality),
      kind: 'edit',
      units: urls.length,
      unitLabel: 'image',
      note: `${label} · ${quality}`,
    });
    return mediaFromUrls(urls, { prompt, model, version, variant, outputFormat, mode: 'edit' });
  } catch (error) {
    task.fail(error);
    throw error;
  }
};

export const generateImageWithOpenAiGptImage2 = (
  prompt: string,
  opts?: Omit<OpenAiImageOptions, 'version' | 'variant'>,
) => generateImageWithOpenAiGptImage(prompt, { ...opts, version: '2', variant: 'flare' });

export const editImageWithOpenAiGptImage2 = (
  prompt: string,
  image: OpenAiImagePayload | OpenAiImagePayload[],
  opts?: Omit<OpenAiEditOptions, 'version' | 'variant'>,
) => editImageWithOpenAiGptImage(prompt, image, { ...opts, version: '2', variant: 'flare' });
