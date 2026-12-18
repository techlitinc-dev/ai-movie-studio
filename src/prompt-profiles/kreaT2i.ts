/**
 * Krea T2I profile (Krea 3 T2I, Krea 2 Large T2I, Krea 2 Turbo T2I).
 * Natural aesthetic prose; aspect ratio sent via API parameter; negatives only on Krea 3 T2I.
 */

import { resolveMediaBackend } from './resolveMediaBackend';
import {
  formatInImageTextClause,
  lintStillDialogueAndRatio,
  resolveStillMediumPhrase,
  stripAspectRatioProse,
  toFrozenStillProse,
} from './stillCommon';
import type { CompiledMediaPrompt, PromptContext, PromptLintIssue, PromptProfile } from './types';

const DEFAULT_KREA3_NEGATIVES =
  'watermark, logo, subtitle text, deformed hands, extra fingers, plastic skin, oversaturated colors';

const KREA_T2I_GUIDE =
  'Target model: Krea 3 (text-to-image). Natural aesthetic prose: subject and frozen action moment -> framing and composition -> light direction and quality -> color palette and material texture -> optical/film finish. Negatives go in the negative_prompt API field, aspect ratio in image_size API parameter — never write aspect ratios or "Avoid:" lists in the prompt. For reference-driven edits use Krea 3 Edit.';

const lintKreaT2i = (prompt: string, ctx?: Partial<PromptContext>): PromptLintIssue[] => {
  const issues = lintStillDialogueAndRatio(prompt, 'KREA', {
    inImageText: ctx?.inImageText,
    expectedDialogue: ctx?.spokenLines?.map((l) => l.surfaceText),
  });
  const noStarts = prompt
    .split(/(?<=[.!?])\s+/)
    .filter((s) => /^\s*(?:No|Avoid:|Do not)\b/i.test(s)).length;
  if (noStarts >= 3) {
    issues.push({
      ruleId: 'KREA_NEGATIVES_IN_PROMPT',
      severity: 'warning',
      message: 'Move negative lists out of Krea prompt prose into negativePrompt.',
    });
  }
  return issues;
};

export const compileKreaT2i = (ctx: PromptContext): CompiledMediaPrompt => {
  const resolved = resolveMediaBackend(ctx.modelId, { kind: 'image' });
  const isKrea3 = resolved.backendKey === 'krea-3-t2i';
  const isKrea2Large = resolved.backendKey === 'krea-2-large-t2i';
  const warnings: PromptLintIssue[] = [];

  if (isKrea2Large && (ctx.references?.length ?? 0) > 0) {
    warnings.push({
      ruleId: 'KREA2_STYLE_ONLY_REFS',
      severity: 'warning',
      message:
        'Krea 2 Large references are image_style_references (style only) — use Krea 3 Edit or Qwen Edit to preserve a specific face.',
    });
  }

  const medium = resolveStillMediumPhrase(ctx.medium);
  const rawAction = ctx.peakPoseSummary || ctx.primaryAction || ctx.rawPromptFallback || '';
  const frozen = toFrozenStillProse(stripAspectRatioProse(rawAction));
  warnings.push(...frozen.warnings);

  const sentences: string[] = [];
  if (frozen.prose) sentences.push(`${medium}: ${frozen.prose}`);
  else sentences.push(medium);

  if (ctx.framing) sentences.push(stripAspectRatioProse(ctx.framing));
  if (ctx.environment || ctx.locationName) {
    sentences.push(stripAspectRatioProse(ctx.environment || ctx.locationName || ''));
  }
  if (ctx.lighting) sentences.push(stripAspectRatioProse(ctx.lighting));
  if (isKrea2Large && (ctx.references?.length ?? 0) > 0) {
    sentences.push('Maintain the overall palette and texture mood of the style references.');
  }
  if (ctx.inImageText) {
    sentences.push(formatInImageTextClause(ctx.inImageText));
  } else if (!isKrea3) {
    sentences.push('Clean uncluttered frame without captions or extra people.');
  }

  const prompt = sentences
    .filter(Boolean)
    .map((s) => (/[.!?]$/.test(s) ? s : `${s}.`))
    .join(' ');

  const extraNegs = (ctx.exclusions ?? []).filter(Boolean).join(', ');
  const negativePrompt = isKrea3
    ? [DEFAULT_KREA3_NEGATIVES, extraNegs].filter(Boolean).join(', ')
    : undefined;

  const lintIssues = lintKreaT2i(prompt, ctx);
  return {
    modelId: ctx.modelId,
    backendKey: resolved.backendKey,
    prompt,
    negativePrompt,
    expectedDialogue: [],
    orderedReferences: [],
    referenceTokens: [],
    apiExtra: {
      ...(ctx.aspectRatio ? { aspect_ratio: ctx.aspectRatio } : {}),
    },
    warnings: [...warnings, ...lintIssues],
  };
};

export const kreaT2iProfile: PromptProfile = {
  id: 'krea-t2i',
  kind: 'image',
  guide: KREA_T2I_GUIDE,
  maxRefs: 0,
  match: (modelId, backendKey) =>
    backendKey === 'krea-3-t2i' ||
    backendKey === 'krea-2-large-t2i' ||
    backendKey === 'krea-2-turbo-t2i' ||
    /^krea-(3|2)-/.test(modelId.toLowerCase()) && !modelId.toLowerCase().includes('edit'),
  compile: compileKreaT2i,
  lint: lintKreaT2i,
};
