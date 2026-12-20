/**
 * Non-Gemini-SDK image generation, editing, relighting, and poster router.
 * Uses FAL (Krea 3, Seedream, Qwen Edit, Nano Banana 2, Ideogram), Replicate, or OpenAI Images.
 */

import type { MediaItem, ReferenceItem, StoryBible } from '../types';
import {
  editImageWithFalKrea3,
  editImageWithFalNanoBanana2,
  editImageWithFalQwenImage21,
  generateImageWithFalIdeogramV4,
  generateImageWithFalKrea3,
  generateImageWithFalNanoBanana2,
  generateImageWithFalSeedreamV5Pro,
} from './falAiService';
import { generateImageWithOpenAiGptImage, openAiImageSize } from './openAiImageService';
import { generateImageWithFlux2Turbo } from './replicateService';
import { generateTextWithLlm } from './textGenerationService';

export const GEMINI_NANO_BANANA_21_IMAGE_MODEL = 'gemini-nano-banana-2.1';
export type GeminiReferenceImageModel =
  | 'gemini-3.1-flash-image-preview'
  | 'gemini-3-pro-image-preview'
  | typeof GEMINI_NANO_BANANA_21_IMAGE_MODEL;

const getKey = (name: string): string => {
  try {
    return typeof localStorage !== 'undefined' ? (localStorage.getItem(name) || '').trim() : '';
  } catch {
    return '';
  }
};

const normalizeAspect = (raw?: string): '16:9' | '9:16' | '1:1' | '4:3' | '3:4' => {
  if (raw === '9:16' || raw === '1:1' || raw === '4:3' || raw === '3:4') return raw;
  return '16:9';
};

export const generateTextToImage = async (
  prompt: string,
  aspectRatio?: string,
  imageSize?: string,
): Promise<MediaItem> => {
  const ratio = normalizeAspect(aspectRatio);

  if (getKey('fal_api_key')) {
    return generateImageWithFalKrea3(prompt, { aspectRatio: ratio as any, imageSize: imageSize as any } as any);
  }
  if (getKey('replicate_api_key')) {
    return generateImageWithFlux2Turbo(prompt, ratio);
  }
  if (getKey('openai_api_key')) {
    return generateImageWithOpenAiGptImage(prompt, { size: openAiImageSize(ratio) } as any);
  }

  throw new Error(
    'No image provider API key configured. Add a fal.ai, Replicate, or OpenAI key in Settings → Media providers.',
  );
};

export const generateImageWithNano = async (
  prompt: string,
  aspectRatioOrOpts?: string | { aspectRatio?: string; imageSize?: string; model?: string },
  imageSize?: string,
): Promise<MediaItem> => {
  const aspectRatio = typeof aspectRatioOrOpts === 'string' ? aspectRatioOrOpts : aspectRatioOrOpts?.aspectRatio;
  const size = typeof aspectRatioOrOpts === 'object' ? aspectRatioOrOpts?.imageSize : imageSize;
  if (getKey('fal_api_key')) {
    try {
      return await generateImageWithFalNanoBanana2(prompt, { aspectRatio: normalizeAspect(aspectRatio) } as any);
    } catch {
      return generateImageWithFalSeedreamV5Pro(prompt, { aspectRatio: normalizeAspect(aspectRatio) } as any);
    }
  }
  return generateTextToImage(prompt, aspectRatio, size);
};

export const generateImageWithGemini3Pro = async (
  prompt: string,
  aspectRatio: string,
  imageSize: string,
): Promise<MediaItem> => {
  return generateTextToImage(prompt, aspectRatio, imageSize);
};

export const generateImageWithImagen = async (
  prompt: string,
  aspectRatio: '1:1' | '16:9' | '9:16' | '4:3' | '3:4',
): Promise<MediaItem> => {
  return generateTextToImage(prompt, aspectRatio);
};

export const editImage = async (
  prompt: string,
  image: { base64: string; mimeType: string },
  referenceImage?: { base64: string; mimeType: string },
): Promise<MediaItem> => {
  const refs = referenceImage ? [image, referenceImage] : [image];
  if (getKey('fal_api_key')) {
    try {
      const items = await editImageWithFalKrea3(prompt, refs as any, {});
      if (items[0]) return items[0];
    } catch {
      const items = await editImageWithFalQwenImage21(prompt, refs as any, {});
      if (items[0]) return items[0];
    }
  }
  throw new Error('Image editing requires a fal.ai key in Settings → Media providers.');
};

export const relightImageWithGemini3Pro = async (
  imageOrPrompt: { base64: string; mimeType: string } | string,
  instructionOrImage: string | { base64: string; mimeType: string },
  aspectRatio?: string,
  _imageSize?: string,
): Promise<MediaItem> => {
  const image = typeof imageOrPrompt === 'object' ? imageOrPrompt : (instructionOrImage as { base64: string; mimeType: string });
  const instruction = typeof imageOrPrompt === 'string' ? imageOrPrompt : (instructionOrImage as string);
  const relightPrompt = `Change only lighting direction, quality, and contrast as requested: ${instruction}. Preserve identity, face, pose, wardrobe, props, and room geometry.`;
  if (getKey('fal_api_key')) {
    const items = await editImageWithFalKrea3(relightPrompt, [image] as any, { aspectRatio: aspectRatio as any } as any);
    if (items[0]) return items[0];
  }
  return editImage(relightPrompt, image);
};

export const generateImageWithReferences = async (
  prompt: string,
  referenceImages: Array<{ base64: string; mimeType: string }>,
  _unusedArg?: any,
  modelOverride?: any,
  optsOverride?: any,
): Promise<MediaItem> => {
  const opts = optsOverride ?? (typeof modelOverride === 'object' ? modelOverride : typeof _unusedArg === 'object' ? _unusedArg : {});
  const model = String(typeof modelOverride === 'string' ? modelOverride : opts?.model || '').toLowerCase();
  if (!referenceImages || referenceImages.length === 0) {
    return generateTextToImage(prompt, opts?.aspectRatio, opts?.imageSize);
  }
  if (getKey('fal_api_key')) {
    if (model.includes('qwen')) {
      const items = await editImageWithFalQwenImage21(prompt, referenceImages.slice(0, 10) as any, opts || {});
      if (items[0]) return items[0];
    }
    if (model.includes('nano')) {
      const items = await editImageWithFalNanoBanana2(prompt, referenceImages as any, opts || {});
      if (items[0]) return items[0];
    }
    const items = await editImageWithFalKrea3(prompt, referenceImages.slice(0, 8) as any, opts || {});
    if (items[0]) return items[0];
  }
  throw new Error('Reference image generation requires a fal.ai key in Settings → Media providers.');
};

export const generateMoviePoster = async (
  bible: StoryBible,
  references: ReferenceItem[],
  style: string,
): Promise<MediaItem> => {
  const concept = await generateTextWithLlm(
    `Create a concise theatrical movie poster prompt for:\nTitle: ${bible.title || 'Untitled'}\nLogline: ${bible.logline || ''}\nStyle: ${style || 'cinematic'}\nCharacters: ${references.filter((r) => r.type === 'character').map((r) => r.name).join(', ')}\nInclude the quoted title text clearly. Output ONLY the image prompt.`,
    {
      slot: 'writer',
      temperature: 0.7,
      maxTokens: 500,
      taskLabel: 'movie-poster-prompt',
    },
  );
  if (getKey('fal_api_key')) {
    try {
      return await generateImageWithFalIdeogramV4(concept.trim(), { aspectRatio: '2:3' } as any);
    } catch {
      return generateImageWithFalKrea3(concept.trim(), { aspectRatio: '2:3' } as any);
    }
  }
  return generateTextToImage(concept.trim(), '3:4');
};
