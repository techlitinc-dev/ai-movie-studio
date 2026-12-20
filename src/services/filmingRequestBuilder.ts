/**
 * Pure request builder for MiniMax H3 Filming requests (Ref2VA & Base I2VA/FL2VA/T2VA).
 * Guarantees:
 * - promptExpansion === 'disabled' on dialogue prompts
 * - expectedDialogue matches compiled <d> bodies verbatim
 * - No legacy "REFERENCE IMAGES:" header appended inside H3 prompt text
 */

import {
  assertDialogueInPrompt,
  assertH3MechanicalPrompt,
  compileMiniMaxH3Ref2Va,
  compileMiniMaxH3Base,
  resolveH3Mode,
  type PromptContext,
  type ReferenceItemForPrompt,
} from '../prompt-profiles';
import { clampVideoDurationForModel } from './videoDurationOptions';

export type H3FilmingRequest = {
  modelId: string;
  mode: 'T2VA' | 'I2VA' | 'FL2VA' | 'L2VA' | 'Ref2VA';
  prompt: string;
  orderedReferences: ReferenceItemForPrompt[];
  helperOpts: {
    durationSeconds: number;
    promptExpansion: 'disabled' | 'auto';
    enhancePrompt: false;
    suppressHandleFallbackAppend: true;
    expectedDialogue: string[];
    h3PromptFormat: 'ref2va' | 'base';
    vocalEventKinds: Array<'on-camera' | 'vo' | 'narration' | 'offscreen'>;
    speakerKeys: string[];
    attachedImageCount: number;
    attachedAudioCount: number;
  };
  warnings: string[];
};

export const buildH3FilmingRequest = (input: {
  modelId: string;
  hostKind: 'fal' | 'higgsfield' | 'machgen' | 'official-api' | 'comfy';
  ctx: PromptContext;
}): H3FilmingRequest => {
  const durationSeconds = clampVideoDurationForModel(input.ctx.durationSec, input.modelId);
  const refs = input.ctx.references ?? [];
  const modeResult = resolveH3Mode({
    backendKey: input.modelId,
    hostKind: input.hostKind,
    hasStartImage: Boolean(input.ctx.startFrameUrl),
    hasEndImage: Boolean(input.ctx.endFrameUrl),
    referenceCount: refs.length,
    referenceRoles: refs.map((r) => r.role),
  });

  if ((modeResult as { conflict?: boolean }).conflict) {
    throw new Error(
      `H3_FRAME_ROLE_CONFLICT: Cannot mix exact start/end frames with loose reference images on ${input.hostKind}. Choose exact frame mode (I2VA/FL2VA), Ref2VA mode, or two-pass keyframe -> I2VA.`,
    );
  }

  const compiled =
    modeResult.profileKind === 'ref2va'
      ? compileMiniMaxH3Ref2Va({ ...input.ctx, durationSec: durationSeconds })
      : compileMiniMaxH3Base({ ...input.ctx, durationSec: durationSeconds });

  const cleanPrompt = compiled.prompt.replace(/\bREFERENCE IMAGES:[\s\S]*$/i, '').trim();
  const vocalLines = (input.ctx.spokenLines ?? []).filter((l) => l.channel !== 'mouthed-silent');
  const vocalEventKinds = vocalLines.map((l) =>
    l.channel === 'voiceover-V.O.'
      ? ('vo' as const)
      : l.channel === 'narration'
        ? ('narration' as const)
        : ('on-camera' as const),
  );
  const speakerKeys = vocalLines.map((l) => l.speakerRefId || l.speakerLabel);
  const h3PromptFormat: 'ref2va' | 'base' = modeResult.profileKind;
  const attachedImageCount =
    modeResult.profileKind === 'ref2va'
      ? compiled.orderedReferences.length
      : (input.ctx.startFrameUrl ? 1 : 0) + (input.ctx.endFrameUrl ? 1 : 0);

  const attachedAudioCount = input.ctx.attachedAudioCount ?? 0;

  const dialogueIssues = assertDialogueInPrompt(cleanPrompt, compiled.expectedDialogue, {
    format: h3PromptFormat,
    durationSec: durationSeconds,
    vocalEventKinds,
    speakerKeys,
    attachedImageCount,
    attachedAudioCount,
  });
  const mechIssues = assertH3MechanicalPrompt(cleanPrompt, {
    format: h3PromptFormat,
    durationSec: durationSeconds,
    expectedDialogue: compiled.expectedDialogue,
    attachedImageCount,
    attachedAudioCount,
  });
  const fatal = [...mechIssues, ...dialogueIssues].filter((i) => i.severity === 'error');
  if (fatal.length > 0) {
    throw new Error(`H3_PREFLIGHT_FAILED: ${fatal.map((i) => `${i.ruleId}: ${i.message}`).join(' | ')}`);
  }

  return {
    modelId: input.modelId,
    mode: modeResult.mode,
    prompt: cleanPrompt,
    orderedReferences: compiled.orderedReferences,
    helperOpts: {
      durationSeconds,
      promptExpansion: 'disabled',
      enhancePrompt: false,
      suppressHandleFallbackAppend: true,
      expectedDialogue: compiled.expectedDialogue,
      h3PromptFormat,
      vocalEventKinds,
      speakerKeys,
      attachedImageCount,
      attachedAudioCount,
    },
    warnings: compiled.warnings.map((w) => `[${w.ruleId}] ${w.message}`),
  };
};
