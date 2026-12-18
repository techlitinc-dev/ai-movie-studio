/**
 * Reserved hook for future verified MiniMax H3 still endpoint.
 * Intentionally matches nothing until a verified image endpoint ID is supplied.
 */

import type { PromptProfile } from './types';

export const h3StillReservedProfile: PromptProfile = {
  id: 'minimax-h3-image-reserved',
  kind: 'image',
  guide: 'Reserved placeholder — MiniMax H3 still endpoint not yet configured; use Krea or Qwen Edit for stills.',
  maxRefs: 0,
  match: () => false,
  compile: (ctx) => ({
    modelId: ctx.modelId,
    backendKey: 'h3-still-reserved',
    prompt: ctx.peakPoseSummary || ctx.primaryAction || '',
    expectedDialogue: [],
    orderedReferences: [],
    referenceTokens: [],
    warnings: [],
  }),
  lint: () => [],
};
