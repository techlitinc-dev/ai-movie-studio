/**
 * Non-Gemini-SDK video generation router.
 * Routes Veo requests to Replicate's hosted Veo endpoint (uses replicate_api_key).
 */

import type { MediaItem } from '../types';
import { generateVideoWithVeoReplicate } from './replicateService';

export const generateVideoWithVeo = (
  prompt: string,
  onProgress?: ((message: string) => void) | string,
  aspectRatio?: string | { base64: string; mimeType: string },
  referenceImage?: { base64: string; mimeType: string } | string,
  model?: string | ((message: string) => void),
): Promise<MediaItem> => {
  const cb = typeof onProgress === 'function' ? onProgress : typeof model === 'function' ? model : undefined;
  const ratio = typeof aspectRatio === 'string' ? aspectRatio : typeof onProgress === 'string' ? onProgress : '16:9';
  const ref =
    referenceImage && typeof referenceImage === 'object'
      ? referenceImage
      : aspectRatio && typeof aspectRatio === 'object'
        ? aspectRatio
        : undefined;
  const modelId = typeof model === 'string' ? model : 'veo-3.1-fast-generate-preview';
  return generateVideoWithVeoReplicate(prompt, ratio, modelId, ref, cb);
};
