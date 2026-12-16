import type { MediaItem } from '../types';
import { recordUsage } from '../utils/usageTracker.ts';

export const RUNPOD_API_KEY_STORAGE_KEY = 'runpod_api_key';
export const RUNPOD_Z_IMAGE_TURBO_ENDPOINT = 'z-image-turbo';
export const RUNPOD_QWEN_IMAGE_EDIT_2511_ENDPOINT = 'qwen-image-edit-2511';
export const RUNPOD_QWEN_IMAGE_EDIT_2511_MAX_IMAGES = 3;

const API_BASE = 'https://api.runpod.ai/v2';
const POLL_INTERVAL_MS = 2000;
const POLL_TIMEOUT_MS = 180_000;

export type RunPodImageReference = { base64: string; mimeType: string };

const storage = (): Storage | null => {
  try {
    return (globalThis as { localStorage?: Storage }).localStorage ?? null;
  } catch {
    return null;
  }
};

export const getRunPodApiKey = () => storage()?.getItem(RUNPOD_API_KEY_STORAGE_KEY)?.trim() || '';
export const hasRunPodApiKey = () => Boolean(getRunPodApiKey());

export const runPodSizeForAspect = (aspectRatio?: string) => {
  switch (aspectRatio) {
    case '1:1': return '1024*1024';
    case '9:16': return '768*1344';
    case '4:3': return '1152*864';
    case '3:4': return '864*1152';
    case '21:9':
    case '235:100':
    case '239:100':
    case '2:1': return '1536*640';
    case '16:9':
    default: return '1344*768';
  }
};

const toDataUri = (image: RunPodImageReference) => (
  image.base64.startsWith('data:') ? image.base64 : `data:${image.mimeType || 'image/png'};base64,${image.base64}`
);

const errorMessage = async (response: Response) => {
  try {
    const body = await response.json();
    return body?.error?.message || body?.message || JSON.stringify(body);
  } catch {
    return response.statusText || `HTTP ${response.status}`;
  }
};

export const extractImageUrl = (value: unknown): string => {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    for (const entry of value) {
      const url = extractImageUrl(entry);
      if (url) return url;
    }
    return '';
  }
  if (typeof value === 'object') {
    const objectValue = value as Record<string, unknown>;
    if (typeof objectValue.data === 'string' && objectValue.data && (objectValue.type === 'base64' || objectValue.type === 's3_url')) {
      return objectValue.type === 'base64' && !objectValue.data.startsWith('data:')
        ? `data:image/png;base64,${objectValue.data}`
        : objectValue.data;
    }
    for (const key of ['image_url', 'imageUrl', 'url', 'image', 'output', 'images', 'result', 'data']) {
      const url = extractImageUrl(objectValue[key]);
      if (url) return url;
    }
  }
  return '';
};

const ensureDisplayableImageUrl = async (url: string): Promise<string> => {
  if (!url) throw new Error('RunPod returned no image URL.');
  if (url.startsWith('blob:') || url.startsWith('data:')) return url;
  if (typeof URL.createObjectURL !== 'function') return url;
  try {
    const response = await fetch(url);
    if (!response.ok) return url;
    const blob = await response.blob();
    return URL.createObjectURL(blob);
  } catch {
    return url;
  }
};

const runPodFetch = async (path: string, init?: RequestInit) => {
  const apiKey = getRunPodApiKey();
  if (!apiKey) {
    throw new Error('Add your RunPod API key in Settings before using RunPod image models.');
  }
  const response = await fetch(`${API_BASE}/${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      ...(init?.headers || {}),
    },
  });
  if (!response.ok) {
    throw new Error(`RunPod request failed: ${await errorMessage(response)}`);
  }
  return response.json();
};

export const runRunPodJob = async (endpoint: string, input: Record<string, unknown>, timeoutMs = POLL_TIMEOUT_MS) => {
  const started = await runPodFetch(`${endpoint}/run`, {
    method: 'POST',
    body: JSON.stringify({ input }),
  });

  if (started?.status === 'COMPLETED' || extractImageUrl(started?.output)) {
    return started;
  }

  const jobId = started?.id;
  if (!jobId) {
    throw new Error('RunPod did not return a job ID.');
  }

  const deadline = Date.now() + timeoutMs;
  let lastStatus = 'IN_QUEUE';
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    const status = await runPodFetch(`${endpoint}/status/${jobId}`);
    lastStatus = status?.status || lastStatus;
    if (status?.status === 'COMPLETED') return status;
    if (status?.status === 'FAILED' || status?.status === 'CANCELLED') {
      throw new Error(`RunPod job ${String(status.status).toLowerCase()}: ${status?.error || 'no output'}`);
    }
  }
  throw new Error(`RunPod job timed out after ${Math.round(timeoutMs / 1000)} s (last status: ${lastStatus}).`);
};

/** Runs any user-registered RunPod Hub / Serverless endpoint with a custom input payload. */
export const runRunPodHubEndpoint = async (
  endpointId: string,
  input: Record<string, unknown>,
  opts?: { timeoutMs?: number },
) => {
  const id = endpointId.trim().replace(/^https?:\/\/api\.runpod\.ai\/v2\//, '').replace(/\/(run|runsync|status)$/, '');
  if (!id) throw new Error('RunPod endpoint ID is missing.');
  return runRunPodJob(id, input, opts?.timeoutMs ?? 10 * 60 * 1000);
};

/** Runs an API-format ComfyUI workflow on a hosted runpod-workers/worker-comfyui endpoint. */
export const generateImageWithRunPodComfyWorkflow = async (
  endpointId: string,
  workflow: Record<string, unknown>,
  images?: Array<{ name: string; base64: string; mimeType: string }>,
  opts?: { timeoutMs?: number },
): Promise<MediaItem> => {
  const job = await runRunPodHubEndpoint(endpointId, {
    workflow,
    ...(images?.length ? { images: images.map((img) => ({ name: img.name, image: toDataUri(img) })) } : {}),
  }, { timeoutMs: opts?.timeoutMs ?? 15 * 60 * 1000 });
  const output = (job as { output?: unknown })?.output ?? job;
  const errors = (output as { errors?: unknown })?.errors;
  const imageUrl = await ensureDisplayableImageUrl(extractImageUrl(output));
  recordUsage({
    provider: 'runpod',
    model: `worker-comfyui:${endpointId}`,
    kind: 'image',
    units: 1,
    unitLabel: 'request',
    note: Array.isArray(errors) && errors.length ? `ComfyUI workflow (warnings: ${errors.join('; ')})` : 'ComfyUI hosted workflow',
  });
  return {
    id: `runpod-comfy-${Date.now()}`,
    name: `comfyui_${Date.now()}.png`,
    type: 'image',
    url: imageUrl,
    source: 'generated',
    generatedBy: 'ComfyUI (RunPod Serverless)',
  };
};

const outputImageUrl = (job: unknown) => {
  const url = extractImageUrl((job as { output?: unknown })?.output ?? job);
  if (!url) throw new Error('RunPod completed without an image URL.');
  return url;
};

export const generateImageWithRunPodZImageTurbo = async (
  prompt: string,
  opts?: { aspectRatio?: string; seed?: number; strength?: number },
): Promise<MediaItem> => {
  const job = await runRunPodJob(RUNPOD_Z_IMAGE_TURBO_ENDPOINT, {
    prompt,
    size: runPodSizeForAspect(opts?.aspectRatio),
    strength: opts?.strength ?? 0.8,
    seed: opts?.seed ?? -1,
    output_format: 'png',
    enable_safety_checker: true,
  });
  const imageUrl = await ensureDisplayableImageUrl(outputImageUrl(job));
  recordUsage({
    provider: 'runpod',
    model: RUNPOD_Z_IMAGE_TURBO_ENDPOINT,
    kind: 'image',
    units: 1,
    unitLabel: 'image',
    note: 'RunPod Z Image Turbo generation',
  });
  return {
    id: `runpod-z-image-turbo-${Date.now()}`,
    name: `runpod_z_image_turbo_${prompt.slice(0, 15) || 'image'}.png`,
    type: 'image',
    url: imageUrl,
    source: 'generated',
  };
};

export const generateImageWithRunPodQwenImageEdit2511 = async (
  prompt: string,
  images: RunPodImageReference[],
  opts?: { aspectRatio?: string; seed?: number; outputFormat?: 'jpeg' | 'png' },
): Promise<MediaItem> => {
  if (images.length === 0) {
    throw new Error('RunPod Qwen Image Edit 2511 requires at least one reference image.');
  }
  const job = await runRunPodJob(RUNPOD_QWEN_IMAGE_EDIT_2511_ENDPOINT, {
    enable_base64_output: false,
    enable_sync_mode: false,
    output_format: opts?.outputFormat || 'jpeg',
    prompt,
    seed: opts?.seed ?? -1,
    size: runPodSizeForAspect(opts?.aspectRatio),
    images: images.slice(0, RUNPOD_QWEN_IMAGE_EDIT_2511_MAX_IMAGES).map(toDataUri),
  });
  const imageUrl = await ensureDisplayableImageUrl(outputImageUrl(job));
  recordUsage({
    provider: 'runpod',
    model: RUNPOD_QWEN_IMAGE_EDIT_2511_ENDPOINT,
    kind: 'edit',
    units: 1,
    unitLabel: 'request',
    note: 'RunPod Qwen Image Edit 2511',
  });
  return {
    id: `runpod-qwen-image-edit-${Date.now()}`,
    name: `runpod_qwen_image_edit_${prompt.slice(0, 15) || 'image'}.${opts?.outputFormat || 'jpeg'}`,
    type: 'image',
    url: imageUrl,
    source: 'generated',
  };
};
