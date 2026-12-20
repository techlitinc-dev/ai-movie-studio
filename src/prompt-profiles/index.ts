/**
 * Central registry & public API for Model Prompt Profiles.
 */

import { h3BaseProfile } from './h3Base';
import { h3Ref2vaProfile } from './h3Ref2va';
import { h3StillReservedProfile } from './h3Still';
import { klingLegacyProfile, klingV3Profile } from './kling';
import { kreaEditProfile } from './kreaEdit';
import { kreaT2iProfile } from './kreaT2i';
import { genericVideoProfile, veoProfile } from './otherVideo';
import { qwenEditProfile } from './qwenEdit';
import { resolveMediaBackend } from './resolveMediaBackend';
import { seedanceProfile } from './seedance';
import type { CompiledMediaPrompt, PromptContext, PromptLintIssue, PromptProfile } from './types';

export * from './types';
export * from './resolveMediaBackend';
export * from './h3Common';
export * from './h3Base';
export * from './h3Ref2va';
export * from './h3Still';
export * from './stillCommon';
export * from './kreaT2i';
export * from './kreaEdit';
export * from './qwenEdit';
export * from './seedance';
export * from './kling';
export * from './otherVideo';
export * from './compileShot';

export const PROMPT_PROFILES: PromptProfile[] = [
  h3Ref2vaProfile,
  h3BaseProfile,
  seedanceProfile,
  klingV3Profile,
  klingLegacyProfile,
  veoProfile,
  kreaEditProfile,
  kreaT2iProfile,
  qwenEditProfile,
  h3StillReservedProfile,
];

const genericImageProfile: PromptProfile = {
  id: 'generic-image',
  kind: 'image',
  guide: 'Clear concise natural image prompt describing subject, framing, lighting, and material finish.',
  maxRefs: 8,
  match: () => false,
  compile: (ctx) => ({
    modelId: ctx.modelId,
    backendKey: resolveMediaBackend(ctx.modelId, { kind: 'image' }).backendKey,
    prompt: [ctx.peakPoseSummary || ctx.primaryAction || ctx.rawPromptFallback, ctx.framing, ctx.lighting]
      .filter(Boolean)
      .join('. '),
    expectedDialogue: [],
    orderedReferences: ctx.references ?? [],
    referenceTokens: [],
    warnings: [],
  }),
  lint: () => [],
};

export const getPromptProfile = (
  modelId: string | null | undefined,
  kind: 'video' | 'image' = 'video',
  opts?: { hasLooseRefs?: boolean; variantHint?: string },
): PromptProfile => {
  const id = String(modelId || '');
  const resolved = resolveMediaBackend(id, { kind, hasLooseRefs: opts?.hasLooseRefs, variantHint: opts?.variantHint });
  const hit = PROMPT_PROFILES.find((p) => p.kind === kind && p.match(id, resolved.backendKey));
  if (hit) return hit;
  return kind === 'video' ? genericVideoProfile : genericImageProfile;
};

export const isProfileManagedVideoModel = (modelId: string | null | undefined): boolean => {
  if (!modelId) return false;
  const resolved = resolveMediaBackend(modelId, { kind: 'video' });
  return resolved.backendKey !== 'generic-video';
};

export const isProfileManagedImageModel = (modelId: string | null | undefined): boolean => {
  if (!modelId) return false;
  const resolved = resolveMediaBackend(modelId, { kind: 'image' });
  return resolved.backendKey !== 'generic-image';
};

export const compilePromptForModel = (
  modelId: string,
  ctx: PromptContext,
): CompiledMediaPrompt => {
  const profile = getPromptProfile(modelId, ctx.kind, {
    hasLooseRefs: (ctx.references?.length ?? 0) > 0,
    variantHint: ctx.variantHint,
  });
  return profile.compile({ ...ctx, modelId });
};

export const lintPromptForModel = (
  modelId: string,
  prompt: string,
  ctx?: Partial<PromptContext>,
): PromptLintIssue[] => {
  const kind = ctx?.kind ?? 'video';
  const profile = getPromptProfile(modelId, kind, {
    hasLooseRefs: (ctx?.references?.length ?? 0) > 0,
    variantHint: ctx?.variantHint,
  });
  return profile.lint(prompt, ctx);
};

export const promptStyleGuideForModel = (
  modelId: string,
  kind: 'video' | 'image' = 'video',
): string => {
  return getPromptProfile(modelId, kind).guide;
};
