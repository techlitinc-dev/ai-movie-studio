/**
 * Seedance 2.x profile — preserves the 11-block SHOT_VIDEO_PROMPT_GUIDE format.
 */

import { lintShotVideoPrompt } from '../utils/shotVideoPrompt';
import type { CompiledMediaPrompt, PromptContext, PromptLintIssue, PromptProfile } from './types';

const lintSeedance = (prompt: string, ctx?: Partial<PromptContext>): PromptLintIssue[] => {
  return lintShotVideoPrompt(prompt, {
    hasDialogue: (ctx?.spokenLines?.length ?? 0) > 0,
    characters: ctx?.references?.filter((r) => r.role === 'identity')?.length,
    durationSeconds: ctx?.durationSec,
  }).map((issue) => ({
    ruleId: `SEEDANCE_${issue.rule.toUpperCase()}`,
    severity: issue.severity === 'high' ? 'error' : 'warning',
    message: issue.message,
  }));
};

export const compileSeedance = (ctx: PromptContext): CompiledMediaPrompt => {
  const spokenLines = (ctx.spokenLines ?? []).filter((l) => l.channel !== 'mouthed-silent');
  const expectedDialogue = spokenLines.map((l) => l.surfaceText);

  if (ctx.rawPromptFallback && /ACTING TASK|SCENE CONTEXT:/i.test(ctx.rawPromptFallback)) {
    return {
      modelId: ctx.modelId,
      backendKey: 'seedance',
      prompt: ctx.rawPromptFallback,
      expectedDialogue,
      orderedReferences: ctx.references ?? [],
      referenceTokens: (ctx.references ?? []).map((_, i) => `Image ${i + 1}`),
      warnings: lintSeedance(ctx.rawPromptFallback, ctx),
    };
  }

  const refLines = (ctx.references ?? [])
    .map((r, i) => `Image ${i + 1} is ${r.labelName} (${r.role}).`)
    .join(' ');
  const dialogueBlock =
    spokenLines.length > 0
      ? spokenLines
          .map((l) => `${l.speakerLabel} says at ${l.startSecInShot.toFixed(1)}s: "${l.surfaceText}"`)
          .join(' ')
      : 'No spoken dialogue. Listeners lips stay closed.';

  const blocks = [
    `1. SCENE CONTEXT: ${ctx.sceneOverview || ctx.primaryAction || ''}`.trim(),
    refLines ? `2. REFERENCES: ${refLines}` : '',
    `3. FIRST FRAME / BLOCKING: ${ctx.framing || ctx.startState || ''}`.trim(),
    `4. FORMAT: One continuous shot; the camera does not cut on its own.`,
    `5. OPTICS + CAMERA: ${ctx.cameraMotion?.kind ? ctx.cameraMotion.kind : 'locked-off'}.`,
    `6. ACTION + PHYSICS: ${ctx.primaryAction || ''}`.trim(),
    `7. ACTING TASK: Stay engaged in the scene tactic with natural blink cadence and live eyes.`,
    `8. DIALOGUE: ${dialogueBlock}`,
    `9. LIGHT: ${ctx.lighting || 'Natural motivated practical light.'}`,
    `10. AUDIO: ${ctx.roomTonePrompt || 'Quiet room tone, no music.'}`,
    `11. LOCKS + FINAL FRAME: Final frame: ${ctx.endPoseSummary || ctx.endState || 'Hold resting composition.'}`,
  ].filter(Boolean);

  const prompt = blocks.join('\n');
  return {
    modelId: ctx.modelId,
    backendKey: 'seedance',
    prompt,
    expectedDialogue,
    orderedReferences: ctx.references ?? [],
    referenceTokens: (ctx.references ?? []).map((_, i) => `Image ${i + 1}`),
    warnings: lintSeedance(prompt, ctx),
  };
};

export const seedanceProfile: PromptProfile = {
  id: 'seedance',
  kind: 'video',
  guide:
    'Target model: Seedance 2.x. Uses the 11-block SHOT_VIDEO_PROMPT_GUIDE format with verbatim quoted dialogue in block 8 and Final frame: in block 11.',
  maxRefs: 9,
  match: (_modelId, backendKey) => backendKey === 'seedance',
  compile: compileSeedance,
  lint: lintSeedance,
};
