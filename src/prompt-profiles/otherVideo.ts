/**
 * Veo and generic video fallback profiles.
 */

import { assertVerbatimDialogueInOrder } from './kling';
import { resolveMediaBackend } from './resolveMediaBackend';
import type { CompiledMediaPrompt, PromptContext, PromptLintIssue, PromptProfile } from './types';

const lintVeo = (prompt: string, ctx?: Partial<PromptContext>): PromptLintIssue[] => {
  const issues: PromptLintIssue[] = [];
  if (/<d\b[^>]*>/i.test(prompt)) {
    issues.push({
      ruleId: 'VEO_H3_D_TAG_LEAK',
      severity: 'error',
      message: 'Veo prompts use natural quoted dialogue, not H3 <d> tags.',
    });
  }
  const expected = (ctx?.spokenLines ?? [])
    .filter((l) => l.channel !== 'mouthed-silent')
    .map((l) => l.surfaceText);
  if (expected.length > 0) {
    issues.push(...assertVerbatimDialogueInOrder(prompt, expected, 'VEO'));
  }
  return issues;
};

export const compileVeo = (ctx: PromptContext): CompiledMediaPrompt => {
  const spokenLines = (ctx.spokenLines ?? []).filter((l) => l.channel !== 'mouthed-silent');
  const expectedDialogue = spokenLines.map((l) => l.surfaceText);

  const dialogueSentences = spokenLines.map((line) => {
    const speaker = line.speakerLabel || line.speakerRefId || 'Speaker';
    if (line.channel === 'voiceover-V.O.' || line.channel === 'narration') {
      return `Voiceover (V.O.): ${speaker} says in a voiceover, lips not moving: "${line.surfaceText}"`;
    }
    return `${speaker} says: "${line.surfaceText}"`;
  });

  const audioNote =
    dialogueSentences.length > 0
      ? dialogueSentences.join(' ')
      : 'No spoken dialogue; lips remain closed.';
  const soundNote = ctx.roomTonePrompt ? `Ambient sound: ${ctx.roomTonePrompt}.` : '';

  const prompt = [
    ctx.framing,
    ctx.primaryAction || ctx.rawPromptFallback,
    ctx.environment || ctx.locationName,
    ctx.lighting,
    audioNote,
    soundNote,
  ]
    .filter(Boolean)
    .map((s) => (/[.!?"]$/.test(s) ? s : `${s}.`))
    .join(' ');

  return {
    modelId: ctx.modelId,
    backendKey: 'veo',
    prompt,
    expectedDialogue,
    orderedReferences: (ctx.references ?? []).slice(0, 1),
    referenceTokens: [],
    warnings: lintVeo(prompt, ctx),
  };
};

export const veoProfile: PromptProfile = {
  id: 'veo',
  kind: 'video',
  guide:
    'Target model: Veo. Cinematography-first natural prose: framing & lens feel -> subject visual anchor -> single clear action -> environment & lighting -> audio & verbatim quoted dialogue.',
  maxRefs: 1,
  match: (_modelId, backendKey) => backendKey === 'veo',
  compile: compileVeo,
  lint: lintVeo,
};

export const compileGenericVideo = (ctx: PromptContext): CompiledMediaPrompt => {
  const spokenLines = (ctx.spokenLines ?? []).filter((l) => l.channel !== 'mouthed-silent');
  const expectedDialogue = spokenLines.map((l) => l.surfaceText);
  const prompt = [
    ctx.rawPromptFallback || ctx.primaryAction,
    ctx.framing,
    ctx.environment || ctx.locationName,
    ctx.lighting,
    spokenLines.map((l) => `${l.speakerLabel} says: "${l.surfaceText}"`).join(' '),
  ]
    .filter(Boolean)
    .join(' ')
    .trim();

  return {
    modelId: ctx.modelId,
    backendKey: resolveMediaBackend(ctx.modelId, { kind: 'video' }).backendKey,
    prompt,
    expectedDialogue,
    orderedReferences: ctx.references ?? [],
    referenceTokens: [],
    warnings: [],
  };
};

export const genericVideoProfile: PromptProfile = {
  id: 'generic-video',
  kind: 'video',
  guide: 'Natural concise cinematic video prompt describing framing, action, lighting, and sound.',
  maxRefs: 4,
  match: () => false,
  compile: compileGenericVideo,
  lint: () => [],
};
