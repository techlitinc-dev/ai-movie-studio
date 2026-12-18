/**
 * Krea 3 Edit profile (`krea-3-fal-edit`, `krea/v3/edit`).
 * Exact lowercase hyphen `<image-N>` tokens matching `image_urls` upload order (max 8).
 */

import {
  KREA_FACE_MORPH_LOCK,
  computeFrozenLipStateAt,
  formatInImageTextClause,
  lintStillDialogueAndRatio,
  resolveStillMediumPhrase,
  sortStillReferencesByRole,
  stripAspectRatioProse,
  toFrozenStillProse,
} from './stillCommon';
import type { CompiledMediaPrompt, PromptContext, PromptLintIssue, PromptProfile } from './types';

const KREA_EDIT_MAX_REFS = 8;

const KREA_ROLE_ORDER = [
  'start-frame',
  'storyboard-panel',
  'identity',
  'outfit',
  'location',
  'prop',
  'style',
];

const roleLabel = (role: string, name: string): string => {
  switch (role) {
    case 'identity':
      return `${name}'s exact facial identity and hair`;
    case 'outfit':
      return `${name}'s exact garment reference`;
    case 'location':
      return `${name} geometry and light`;
    case 'prop':
      return `${name} prop details`;
    case 'style':
      return `${name} color palette and mood`;
    case 'storyboard-panel':
      return `${name} composition guide`;
    case 'start-frame':
      return `${name} base frame`;
    default:
      return name;
  }
};

const lintKreaEdit = (prompt: string, ctx?: Partial<PromptContext>): PromptLintIssue[] => {
  const issues = lintStillDialogueAndRatio(prompt, 'KREA', {
    inImageText: ctx?.inImageText,
    expectedDialogue: ctx?.spokenLines?.map((l) => l.surfaceText),
  });
  if (/\bimage\s+\d+\b/i.test(prompt)) {
    issues.push({
      ruleId: 'KREA_WRONG_REF_TOKEN_SYNTAX',
      severity: 'error',
      message: 'Krea 3 Edit requires <image-N> tokens (with angle brackets and hyphen), not "image N".',
    });
  }
  if (!/\bPreserve\b/i.test(prompt)) {
    issues.push({
      ruleId: 'KREA_MISSING_PRESERVE_BLOCK',
      severity: 'warning',
      message: 'Krea 3 Edit prompts should include a Preserve block locking identity/geometry.',
    });
  }
  return issues;
};

export const compileKreaEdit = (ctx: PromptContext): CompiledMediaPrompt => {
  const warnings: PromptLintIssue[] = [];
  const inputRefs = (ctx.references ?? []).filter((r) => Boolean(r.url) || Boolean(r.refId));
  const sorted = sortStillReferencesByRole(inputRefs, KREA_ROLE_ORDER);
  if (sorted.length > KREA_EDIT_MAX_REFS) {
    warnings.push({
      ruleId: 'KREA_REFS_TRIMMED',
      severity: 'warning',
      message: `Krea 3 Edit supports at most ${KREA_EDIT_MAX_REFS} references; trimmed ${sorted.length - KREA_EDIT_MAX_REFS} extra.`,
    });
  }
  const orderedReferences = sorted.slice(0, KREA_EDIT_MAX_REFS);
  const referenceTokens = orderedReferences.map((_, idx) => `<image-${idx + 1}>`);

  // Paragraph 1: role binding
  const intro =
    orderedReferences.length === 0
      ? `Single clean scene frame:`
      : orderedReferences.length === 1
        ? `Using <image-1> as the base photograph of ${orderedReferences[0].labelName}:`
        : `Using ${orderedReferences
            .map((r, i) => `<image-${i + 1}> for ${roleLabel(r.role, r.labelName)}`)
            .join(', ')}:`;

  const frozenRaw = ctx.peakPoseSummary || ctx.primaryAction || ctx.rawPromptFallback || '';
  const frozen = toFrozenStillProse(stripAspectRatioProse(frozenRaw));
  warnings.push(...frozen.warnings);

  const lipStates = computeFrozenLipStateAt(
    ctx.spokenLines ?? [],
    Math.min(Math.max(0, ctx.durationSec * 0.5), ctx.durationSec),
    orderedReferences.filter((r) => r.role === 'identity').map((r) => r.subjectKey),
  );
  const lipClause =
    lipStates.length > 0 && ctx.spokenLines && ctx.spokenLines.length > 0
      ? ' ' +
        lipStates
          .map((ls) => {
            const ref = orderedReferences.find((r) => r.subjectKey === ls.subjectKey);
            const label = ref?.labelName || ls.subjectKey;
            return `${label}: ${ls.descriptor}.`;
          })
          .join(' ')
      : '';

  const outfitOverrides = orderedReferences
    .filter((r) => r.role === 'identity' && r.outfitDescription)
    .map((r) => `${r.labelName} wears ${r.outfitDescription}.`);

  const changeBody = [
    ...outfitOverrides,
    frozen.prose ? `${frozen.prose}` : '',
    lipClause.trim(),
  ]
    .filter(Boolean)
    .join(' ');
  const paragraph2 = `Change (only what is stated here): ${changeBody || 'pose and framing as specified.'}`;

  // Paragraph 3: Preserve block with anti-face-morph lock
  const preserveLines = orderedReferences.map((r, i) => {
    const tok = `<image-${i + 1}>`;
    if (r.role === 'identity') {
      return `Preserve from ${tok}: exact skull shape, jaw width, chin length, nose bridge and tip width, eye spacing and shape, natural eyebrow fullness, hairline, skin tone, natural facial landmarks, and apparent age.`;
    }
    if (r.role === 'location') {
      return `Preserve from ${tok}: room geometry, window and door positions, key furniture, hero props, and key light direction.`;
    }
    if (r.role === 'outfit') {
      return `Preserve from ${tok}: exact garment cut, fabric weave, color, and seam details.`;
    }
    return `Preserve from ${tok}: ${r.labelName} anchor details and visual consistency.`;
  });
  const hasIdentity = orderedReferences.some((r) => r.role === 'identity');
  if (hasIdentity) preserveLines.push(KREA_FACE_MORPH_LOCK);
  const paragraph3 = preserveLines.join(' ');

  // Paragraph 4: Frame, light and finish
  const medium = resolveStillMediumPhrase(ctx.medium);
  const isLiveAction = !ctx.medium || /live[- ]?action|photoreal/i.test(ctx.medium);
  const skinNote = isLiveAction
    ? 'visible fine skin pores and natural texture without beauty smoothing'
    : `consistent ${ctx.medium} surface finish`;
  const textClause = ctx.inImageText
    ? formatInImageTextClause(ctx.inImageText)
    : 'No speech bubbles, no subtitles, no captions, no text lettering anywhere in the image.';
  const paragraph4 = `Frame, light and finish: ${stripAspectRatioProse(ctx.framing || 'eye-level cinematic frame')}, ${stripAspectRatioProse(ctx.lighting || 'natural directional light with matching iris catchlights')}, ${skinNote}, ${medium}. Single frozen still photograph, no motion blur, no double exposure, no sequence of poses. ${textClause}`;

  const prompt = [intro, paragraph2, paragraph3, paragraph4].filter(Boolean).join('\n\n');
  const reasoningLevel =
    orderedReferences.length >= 3 && (outfitOverrides.length > 0 || orderedReferences.filter((r) => r.role === 'identity').length >= 2)
      ? 'high'
      : 'medium';

  const lintIssues = lintKreaEdit(prompt, ctx);
  return {
    modelId: ctx.modelId,
    backendKey: 'krea-3-edit',
    prompt,
    expectedDialogue: [],
    orderedReferences,
    referenceTokens,
    apiExtra: {
      reasoning_level: reasoningLevel,
      ...(ctx.aspectRatio ? { aspect_ratio: ctx.aspectRatio } : {}),
    },
    warnings: [...warnings, ...lintIssues],
  };
};

export const kreaEditProfile: PromptProfile = {
  id: 'krea-3-edit',
  kind: 'image',
  guide:
    'Target model: Krea 3 Edit (krea/v3/edit). Four labeled paragraphs using <image-N> tokens matching image_urls order (max 8): role binding -> Change (...) -> Preserve (...) with anti-face-morph lock -> Frame, light and finish. Never include aspect ratios, <d> tags, or spoken quotes.',
  maxRefs: KREA_EDIT_MAX_REFS,
  match: (_modelId, backendKey) => backendKey === 'krea-3-edit',
  compile: compileKreaEdit,
  lint: lintKreaEdit,
};
