/**
 * Canonical model/backend resolver so UI labels, prompt profiles, and API helpers always agree.
 */

export type MediaBackendKey =
  | 'h3-ref2va-fal'
  | 'h3-base-fal'
  | 'h3-base-machgen'
  | 'h3-ref2va-machgen'
  | 'h3-comfy-local'
  | 'kling-v3-native-audio'
  | 'kling-legacy'
  | 'seedance'
  | 'veo'
  | 'krea-3-t2i'
  | 'krea-2-large-t2i'
  | 'krea-2-turbo-t2i'
  | 'krea-3-edit'
  | 'qwen-edit-runpod'
  | 'qwen-edit-fal-21'
  | 'qwen-edit-replicate'
  | 'qwen-multiangle'
  | 'qwen-local-comfy'
  | 'qwen-t2i-fal'
  | 'h3-still-reserved'
  | 'generic-video'
  | 'generic-image';

export type ResolvedMediaBackend = {
  backendKey: MediaBackendKey;
  helper: string;
  maxRefs: number;
  supportsNegativePrompt: boolean;
};

export const resolveMediaBackend = (
  modelId: string | null | undefined,
  opts: { kind?: 'video' | 'image'; hasLooseRefs?: boolean; variantHint?: string } = {},
): ResolvedMediaBackend => {
  const id = String(modelId || '').toLowerCase().trim();

  // Video backends
  if (id === 'minimax-h3-reference-fal' || id.includes('minimax/h3/reference-to-video')) {
    return {
      backendKey: 'h3-ref2va-fal',
      helper: 'generateVideoWithFalMinimaxH3Reference',
      maxRefs: 9,
      supportsNegativePrompt: false,
    };
  }
  // Loose alias used by exported agent packs ("minimax-h3-ref2va").
  if (id.includes('minimax-h3') && (id.includes('ref2va') || id.includes('reference'))) {
    return {
      backendKey: 'h3-ref2va-fal',
      helper: 'generateVideoWithFalMinimaxH3Reference',
      maxRefs: 9,
      supportsNegativePrompt: false,
    };
  }
  if (id === 'minimax-h3-fal' || id.includes('minimax/h3/text-to-video') || id.includes('minimax/h3/image-to-video')) {
    return {
      backendKey: 'h3-base-fal',
      helper: 'generateCatalogVideo',
      maxRefs: 2,
      supportsNegativePrompt: false,
    };
  }
  if (id === 'machgen-minimax-h3' || id === 'machgen-minimax-h3-turbo' || id === 'minimax-h3' || id === 'minimax-h3-turbo') {
    const isRef = Boolean(opts.hasLooseRefs);
    return {
      backendKey: isRef ? 'h3-ref2va-machgen' : 'h3-base-machgen',
      helper: 'generateVideoWithMachgen',
      maxRefs: isRef ? 9 : 2,
      supportsNegativePrompt: false,
    };
  }
  if (id.startsWith('comfyui:') && (id.includes('h3') || id.includes('singularity'))) {
    return {
      backendKey: 'h3-comfy-local',
      helper: 'runSavedComfyWorkflow',
      maxRefs: 9,
      supportsNegativePrompt: false,
    };
  }
  if (id.startsWith('kling-v3') || id.startsWith('kling-o3')) {
    return {
      backendKey: 'kling-v3-native-audio',
      helper: 'generateVideoWithFalKlingV3Image',
      maxRefs: 2,
      supportsNegativePrompt: false,
    };
  }
  if (id.includes('kling')) {
    return {
      backendKey: 'kling-legacy',
      helper: 'generateVideoWithKling',
      maxRefs: 2,
      supportsNegativePrompt: false,
    };
  }
  if (id.includes('seedance')) {
    return {
      backendKey: 'seedance',
      helper: 'generateVideoWithFalSeedanceReference',
      maxRefs: 9,
      supportsNegativePrompt: false,
    };
  }
  if (id.startsWith('veo')) {
    return {
      backendKey: 'veo',
      helper: 'generateVideoWithVeoReplicate',
      maxRefs: 1,
      supportsNegativePrompt: false,
    };
  }

  // Image backends
  if (id === 'krea-3-fal-edit' || id === 'krea-3-edit-fal' || id.includes('krea/v3/edit')) {
    return {
      backendKey: 'krea-3-edit',
      helper: 'editImageWithFalKrea3',
      maxRefs: 8,
      supportsNegativePrompt: false,
    };
  }
  if (id === 'krea-3-fal' || id.includes('krea/v3/text-to-image')) {
    return {
      backendKey: 'krea-3-t2i',
      helper: 'generateImageWithFalKrea3',
      maxRefs: 0,
      supportsNegativePrompt: true,
    };
  }
  if (id === 'krea-2-large-fal') {
    return {
      backendKey: 'krea-2-large-t2i',
      helper: 'generateImageWithFalKrea2',
      maxRefs: 0,
      supportsNegativePrompt: false,
    };
  }
  if (id === 'krea-2-turbo-fal') {
    return {
      backendKey: 'krea-2-turbo-t2i',
      helper: 'generateImageWithFalKrea2',
      maxRefs: 0,
      supportsNegativePrompt: false,
    };
  }
  if (id === 'qwen-image-21-local' || id === 'qwen-image-21-turbo-local') {
    return {
      backendKey: 'qwen-local-comfy',
      helper: 'runSavedComfyWorkflow',
      maxRefs: 4,
      supportsNegativePrompt: true,
    };
  }
  if (id === 'qwen-21-fal-edit' || id === 'qwen-image-21-fal') {
    return {
      backendKey: 'qwen-edit-fal-21',
      helper: 'editImageWithFalQwenImage21',
      maxRefs: 10,
      supportsNegativePrompt: true,
    };
  }
  if (id === 'qwen' || id === 'qwen-edit-runpod') {
    return {
      backendKey: 'qwen-edit-runpod',
      helper: 'generateImageWithRunPodQwenImageEdit2511',
      maxRefs: 3,
      supportsNegativePrompt: false,
    };
  }
  if (id === 'qwen-edit-replicate') {
    return {
      backendKey: 'qwen-edit-replicate',
      helper: 'editImageWithQwen',
      maxRefs: 3,
      supportsNegativePrompt: false,
    };
  }
  if (id === 'qwen-multiangle-fal' || id === 'qwen-multiangle') {
    return {
      backendKey: 'qwen-multiangle',
      helper: id === 'qwen-multiangle-fal' ? 'editImageWithFalQwenMultiAngle' : 'editImageWithQwenMultiAngle',
      maxRefs: id === 'qwen-multiangle-fal' ? 4 : 1,
      supportsNegativePrompt: false,
    };
  }
  if (id === 'qwen-21-fal' || id === 'qwen-max-fal-t2i') {
    return {
      backendKey: 'qwen-t2i-fal',
      helper: id === 'qwen-21-fal' ? 'generateImageWithFalQwenImage21' : 'generateImageWithFalQwenImageMax',
      maxRefs: 0,
      supportsNegativePrompt: true,
    };
  }

  if (opts.kind === 'image') {
    return { backendKey: 'generic-image', helper: 'generateTextToImage', maxRefs: 8, supportsNegativePrompt: false };
  }
  return { backendKey: 'generic-video', helper: 'generateCatalogVideo', maxRefs: 4, supportsNegativePrompt: false };
};
