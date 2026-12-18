/**
 * Vision-language analysis routed exclusively through the OpenAI-compatible `vision` slot.
 */

import { llmRouter, type ContentPart } from '../llm';

const toDataUrl = (image: { base64: string; mimeType: string }): string => {
  if (image.base64.startsWith('data:')) return image.base64;
  return `data:${image.mimeType || 'image/png'};base64,${image.base64}`;
};

export const analyzeImages = async (
  prompt: string,
  images: Array<{ base64: string; mimeType: string }>,
  opts: { detail?: 'auto' | 'low' | 'high'; signal?: AbortSignal; maxTokens?: number } = {},
): Promise<string> => {
  const content: ContentPart[] = [
    { type: 'text', text: prompt },
    ...images.map((img) => ({
      type: 'image_url' as const,
      image_url: { url: toDataUrl(img), detail: opts.detail ?? 'auto' },
    })),
  ];

  const res = await llmRouter.chat({
    slot: 'vision',
    messages: [{ role: 'user', content }],
    temperature: 0.2,
    maxTokens: opts.maxTokens ?? 2048,
    requireVision: true,
    taskLabel: 'vision-analyze-images',
    signal: opts.signal,
  });
  return res.content;
};

export const analyzeImage = async (
  prompt: string,
  image: { base64: string; mimeType: string },
  opts: { detail?: 'auto' | 'low' | 'high'; signal?: AbortSignal; maxTokens?: number } = {},
): Promise<string> => {
  return analyzeImages(prompt, [image], opts);
};
