/**
 * Kling profiles:
 * - Kling v3 / o3 native-audio (when generateAudio !== false, embeds verbatim quoted dialogue).
 * - Legacy Kling (supportsAudioCues: false — never promises spoken audio in prompt).
 */

import { resolveMediaBackend } from './resolveMediaBackend';
import type { CompiledMediaPrompt, PromptContext, PromptLintIssue, PromptProfile } from './types';

export const assertVerbatimDialogueInOrder = (
  prompt: string,
  expectedDialogue: string[],
  rulePrefix: string,
): PromptLintIssue[] => {
  const issues: PromptLintIssue[] = [];
  let cursor = 0;
  for (const line of expectedDialogue) {
    const idx = prompt.indexOf(line, cursor);
    if (idx < 0) {
      issues.push({
        ruleId: `${rulePrefix}_DIALOGUE_MISSING_OR_OUT_OF_ORDER`,
        severity: 'error',
        message: `Expected verbatim dialogue "${line}" missing or out of order.`,
      });
    } else {
      cursor = idx + line.length;
    }
  }
  return issues;
};

const lintKlingV3 = (prompt: string, ctx?: Partial<PromptContext>): PromptLintIssue[] => {
  const issues: PromptLintIssue[] = [];
  if (/<d\b[^>]*>/i.test(prompt)) {
    issues.push({
      ruleId: 'KLING_H3_D_TAG_LEAK',
      severity: 'error',
      message: 'Kling prompts must use natural quoted dialogue, not H3 <d> tags.',
    });
  }
  if (/ACTING TASK|SCENE CONTEXT:/i.test(prompt)) {
    issues.push({
      ruleId: 'KLING_SEEDANCE_HEADER_LEAK',
      severity: 'warning',
      message: 'Remove Seedance block headers from Kling prompts.',
    });
  }
  const expected = (ctx?.spokenLines ?? [])
    .filter((l) => l.channel !== 'mouthed-silent')
    .map((l) => l.surfaceText);
  if (expected.length > 0) {
    issues.push(...assertVerbatimDialogueInOrder(prompt, expected, 'KLING'));
  }
  return issues;
};

export const compileKlingV3 = (ctx: PromptContext): CompiledMediaPrompt => {
  const spokenLines = (ctx.spokenLines ?? []).filter((l) => l.channel !== 'mouthed-silent');
  const audioEnabled = (ctx as { generateAudio?: boolean }).generateAudio !== false;

  const subjectLine = [ctx.framing, ctx.primaryAction || ctx.rawPromptFallback]
    .filter(Boolean)
    .join('. ');
  const envLine = [ctx.environment || ctx.locationName, ctx.lighting].filter(Boolean).join(', ');
  const cameraLine = ctx.cameraMotion?.kind
    ? ctx.cameraMotion.kind === 'locked-off'
      ? 'Camera holds locked-off static.'
      : `Camera performs a restrained ${ctx.cameraMotion.kind}.`
    : '';

  let dialogueBlock = '';
  let expectedDialogue: string[] = [];
  if (audioEnabled && spokenLines.length > 0) {
    expectedDialogue = spokenLines.map((l) => l.surfaceText);
    dialogueBlock = spokenLines
      .map((line) => {
        const speaker = line.speakerLabel || line.speakerRefId || 'Speaker';
        if (line.channel === 'voiceover-V.O.' || line.channel === 'narration') {
          return `${speaker} says in a voiceover while lips remain closed: "${line.surfaceText}"`;
        }
        return `${speaker} says: "${line.surfaceText}"`;
      })
      .join(' ');
  } else if (!audioEnabled && spokenLines.length > 0) {
    dialogueBlock = 'Visual performance only; lips move briefly and settle closed. Silent video for post-dub.';
  } else {
    dialogueBlock = 'No spoken dialogue; lips remain closed.';
  }

  const prompt = [subjectLine, envLine, cameraLine, dialogueBlock]
    .filter(Boolean)
    .map((s) => (/[.!?"]$/.test(s) ? s : `${s}.`))
    .join(' ');

  return {
    modelId: ctx.modelId,
    backendKey: 'kling-v3-native-audio',
    prompt,
    expectedDialogue,
    orderedReferences: ctx.references ?? [],
    referenceTokens: [],
    apiExtra: {
      generateAudio: audioEnabled,
      ...(!audioEnabled && spokenLines.length > 0
        ? { mouthSyncNote: spokenLines.map((l) => `${l.speakerLabel}: ${l.surfaceText}`).join(' | ') }
        : {}),
    },
    warnings: lintKlingV3(prompt, audioEnabled ? ctx : { ...ctx, spokenLines: [] }),
  };
};

export const compileKlingLegacy = (ctx: PromptContext): CompiledMediaPrompt => {
  const prompt = [
    ctx.framing,
    ctx.primaryAction || ctx.rawPromptFallback,
    ctx.environment || ctx.locationName,
    ctx.lighting,
  ]
    .filter(Boolean)
    .map((s) => (/[.!?]$/.test(s) ? s : `${s}.`))
    .join(' ');

  return {
    modelId: ctx.modelId,
    backendKey: resolveMediaBackend(ctx.modelId, { kind: 'video' }).backendKey,
    prompt,
    expectedDialogue: [],
    orderedReferences: ctx.references ?? [],
    referenceTokens: [],
    warnings: [],
  };
};

export const klingV3Profile: PromptProfile = {
  id: 'kling-v3-audio',
  kind: 'video',
  guide:
    'Target model: Kling v3/o3 (native audio). Subject/position -> action & acting -> single camera move -> lighting -> verbatim quoted dialogue last. No <d> tags, no Seedance block headers.',
  maxRefs: 2,
  match: (_modelId, backendKey) => backendKey === 'kling-v3-native-audio',
  compile: compileKlingV3,
  lint: lintKlingV3,
};

export const klingLegacyProfile: PromptProfile = {
  id: 'kling-legacy',
  kind: 'video',
  guide:
    'Target model: Kling (legacy non-audio). Visual choreography only; spoken lines are kept on schedule for external TTS dubbing.',
  maxRefs: 2,
  match: (_modelId, backendKey) => backendKey === 'kling-legacy',
  compile: compileKlingLegacy,
  lint: () => [],
};
