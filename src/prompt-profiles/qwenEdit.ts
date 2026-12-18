/**
 * Qwen Edit profile (`qwen-edit-runpod` <=3, `qwen-edit-fal-21` <=10, `qwen-edit-replicate` <=3,
 * `qwen-multiangle`, `qwen-local-comfy`). Uses plain lowercase `image N` tokens.
 */

import { RUNPOD_QWEN_IMAGE_EDIT_2511_MAX_IMAGES } from '../services/runpodImageService';
import { resolveMediaBackend } from './resolveMediaBackend';
import {
  formatInImageTextClause,
  lintStillDialogueAndRatio,
  sortStillReferencesByRole,
  stripAspectRatioProse,
  toFrozenStillProse,
} from './stillCommon';
import type { CompiledMediaPrompt, PromptContext, PromptLintIssue, PromptProfile } from './types';

export const REPLICATE_QWEN_MAX_REFS = 3;
export const FAL_QWEN_21_MAX_REFS = 10;

const QWEN_ROLE_ORDER = [
  'identity',
  'outfit',
  'location',
  'prop',
  'style',
  'storyboard-panel',
  'start-frame',
];

const DEFAULT_QWEN_NEGATIVES =
  'extra fingers, deformed hands, warped face, plastic skin, beauty filter, watermark, logo, blurry';

const maxRefsForBackend = (backendKey: string): number => {
  if (backendKey === 'qwen-edit-runpod') return RUNPOD_QWEN_IMAGE_EDIT_2511_MAX_IMAGES;
  if (backendKey === 'qwen-edit-fal-21') return FAL_QWEN_21_MAX_REFS;
  if (backendKey === 'qwen-edit-replicate') return REPLICATE_QWEN_MAX_REFS;
  if (backendKey === 'qwen-multiangle') return 4;
  return RUNPOD_QWEN_IMAGE_EDIT_2511_MAX_IMAGES;
};

const lintQwenEdit = (prompt: string, ctx?: Partial<PromptContext>): PromptLintIssue[] => {
  const issues = lintStillDialogueAndRatio(prompt, 'QWEN', {
    inImageText: ctx?.inImageText,
    expectedDialogue: ctx?.spokenLines?.map((l) => l.surfaceText),
  });
  if (/<image-\d+>/i.test(prompt)) {
    issues.push({
      ruleId: 'QWEN_WRONG_REF_TOKEN_SYNTAX',
      severity: 'error',
      message: 'Qwen Edit uses plain "image N" tokens, not Krea "<image-N>" tokens.',
    });
  }
  const maxAllowed = ctx?.references?.length;
  if (typeof maxAllowed === 'number' && maxAllowed > 0) {
    const matches = prompt.matchAll(/\bimage\s+(\d+)\b/gi);
    for (const match of matches) {
      const idx = Number(match[1]);
      if (idx > maxAllowed) {
        issues.push({
          ruleId: 'QWEN_IMAGE_INDEX_OUT_OF_RANGE',
          severity: 'error',
          message: `Prompt references "image ${idx}" but only ${maxAllowed} images are attached.`,
        });
      }
    }
  }
  return issues;
};

export const compileQwenEdit = (ctx: PromptContext): CompiledMediaPrompt => {
  const resolved = resolveMediaBackend(ctx.modelId, { kind: 'image', variantHint: ctx.variantHint });
  const maxRefs = maxRefsForBackend(resolved.backendKey);
  const warnings: PromptLintIssue[] = [];

  const inputRefs = ctx.references ?? [];
  const sorted = sortStillReferencesByRole(inputRefs, QWEN_ROLE_ORDER);
  if (sorted.length > maxRefs) {
    const dropped = sorted.slice(maxRefs).map((r) => r.labelName).join(', ');
    warnings.push({
      ruleId: 'QWEN_REFS_TRIMMED',
      severity: 'warning',
      message: `refs-trimmed-to-backend-cap: kept ${maxRefs} of ${sorted.length} refs for ${resolved.backendKey} (dropped: ${dropped}).`,
    });
  }
  const orderedReferences = sorted.slice(0, maxRefs);
  const referenceTokens = orderedReferences.map((_, idx) => `image ${idx + 1}`);

  const frozenRaw = ctx.peakPoseSummary || ctx.primaryAction || ctx.rawPromptFallback || '';
  const frozen = toFrozenStillProse(stripAspectRatioProse(frozenRaw));
  warnings.push(...frozen.warnings);

  const binding =
    orderedReferences.length === 0
      ? 'Create one natural photograph:'
      : orderedReferences.length === 1
        ? `Edit image 1 (${orderedReferences[0].labelName}) as one natural photograph:`
        : `Combine ${orderedReferences
            .map((r, i) => `${r.labelName} from image ${i + 1}`)
            .join(', ')} into one coherent photograph:`;

  const outfitNotes = orderedReferences
    .filter((r) => r.role === 'identity' && r.outfitDescription)
    .map((r) => `${r.labelName} wears ${r.outfitDescription}.`);
  const paragraph1 = [binding, ...outfitNotes, stripAspectRatioProse(ctx.framing || ''), frozen.prose]
    .filter(Boolean)
    .join(' ');

  const preserveLines = orderedReferences.map((r, i) => {
    const tok = `image ${i + 1}`;
    if (r.role === 'identity') {
      return `Preserve from ${tok}: exact face identity, head and jaw shape, nose shape, eye distance and eye shape, natural eyebrow thickness, hairline, hair colour, skin tone, and apparent age — the person must remain unmistakably the same individual.`;
    }
    if (r.role === 'location') {
      return `Preserve from ${tok}: the room layout, window placement, light direction, and surface textures.`;
    }
    return `Preserve from ${tok}: ${r.labelName} consistency.`;
  });

  const changesList = [
    ...(outfitNotes.length > 0 ? ['clothing as described above'] : []),
    'body pose and hand positions specified above',
    'gaze target and facial muscle state specified above',
  ];
  const paragraph2 = [
    ...preserveLines,
    `Change only: ${changesList.join(', ')}. All other facial proportions, hair, and room features stay unchanged.`,
  ].join(' ');

  const textClause = ctx.inImageText
    ? formatInImageTextClause(ctx.inImageText)
    : 'Do not add any text, subtitles, speech bubbles or written words to the image.';
  const paragraph3 = `${stripAspectRatioProse(ctx.lighting || 'Natural directional light with clear catchlights')}, realistic skin texture without beauty smoothing. One still photograph, clean sharp focus, no motion blur. ${textClause}`;

  const prompt = [paragraph1, paragraph2, paragraph3].filter(Boolean).join('\n\n');
  const negativePrompt = resolved.supportsNegativePrompt
    ? ctx.inImageText
      ? DEFAULT_QWEN_NEGATIVES
      : `${DEFAULT_QWEN_NEGATIVES}, text, subtitles, speech bubbles`
    : undefined;

  const lintIssues = lintQwenEdit(prompt, { ...ctx, references: orderedReferences });
  return {
    modelId: ctx.modelId,
    backendKey: resolved.backendKey,
    prompt,
    negativePrompt,
    expectedDialogue: [],
    orderedReferences,
    referenceTokens,
    apiExtra: {
      ...(ctx.aspectRatio ? { aspect_ratio: ctx.aspectRatio } : {}),
    },
    warnings: [...warnings, ...lintIssues],
  };
};

export const qwenEditProfile: PromptProfile = {
  id: 'qwen-edit',
  kind: 'image',
  guide:
    'Target model: Qwen Image Edit. Plain lowercase "image N" tokens matching backend upload order (RunPod 2511 <=3, FAL 2.1 <=10, Replicate <=3). Structured Preserve from image N / Change only blocks. No <d> tags, no aspect ratios in prose.',
  maxRefs: FAL_QWEN_21_MAX_REFS,
  match: (_modelId, backendKey) =>
    backendKey === 'qwen-edit-runpod' ||
    backendKey === 'qwen-edit-fal-21' ||
    backendKey === 'qwen-edit-replicate' ||
    backendKey === 'qwen-multiangle' ||
    backendKey === 'qwen-local-comfy',
  compile: compileQwenEdit,
  lint: lintQwenEdit,
};
