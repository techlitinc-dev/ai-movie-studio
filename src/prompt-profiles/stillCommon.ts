/**
 * Shared still-frame helpers for Krea T2I/Edit, Qwen Edit, and reserved H3 Image profiles.
 * - Curated temporal-to-frozen prose safety net
 * - Frozen lip-state calculation from dialogue schedule
 * - Exact mandatory keyframe suffixes & asset templates (character/expression/location/storyboard/keyframe)
 */

import type { PromptContext, PromptLintIssue, ReferenceItemForPrompt } from './types';

export const EXACT_KEYFRAME_FIRST_SUFFIX =
  'This is the exact opening frame for a video; render only the scene, not a storyboard border, labels, contact sheet, or production notes.';
export const EXACT_KEYFRAME_LAST_SUFFIX =
  'This is the exact ending frame for a video; render only the completed scene at its final resting state, not a storyboard border, labels, contact sheet, or production notes.';
export const KREA_FACE_MORPH_LOCK =
  'Changing facial expression alters only transient facial muscles; skull width, jawbone shape, nose proportions, eye spacing, hairline and apparent age remain completely unchanged.';

const TEMPORAL_PHRASE_MAP: Array<[RegExp, string]> = [
  [/\bturns to look\b/gi, 'gaze already fixed toward'],
  [/\bturns around to face\b/gi, 'body and gaze facing'],
  [/\blooks up at\b/gi, 'gaze held upward toward'],
  [/\blooks down at\b/gi, 'gaze held downward toward'],
  [/\bbegins to cry\b/gi, 'eyes wet with pooled tears along the lower lids'],
  [/\bstarts to cry\b/gi, 'eyes wet with pooled tears along the lower lids'],
  [/\bbegins to smile\b/gi, 'mouth corners lifted slightly into a restrained faint smile'],
  [/\bstarts to smile\b/gi, 'mouth corners lifted slightly into a restrained faint smile'],
  [/\bbegins to speak\b/gi, 'lips slightly parted mid-breath'],
  [/\bstarts to speak\b/gi, 'lips slightly parted mid-breath'],
  [/\bblinks\b/gi, 'eyes open with a clear catchlight'],
  [/\bnods\b/gi, 'chin slightly lowered in quiet acknowledgment'],
  [/\bswallows\b/gi, 'throat muscles faintly taut'],
  [/\bsighs\b/gi, 'chest settled low after a quiet exhale'],
  [/\breaches for\b/gi, 'hand extended toward'],
  [/\bsteps back\b/gi, 'weight shifted back'],
  [/\bwalks toward\b/gi, 'paused mid-stride facing'],
  [/\bopens the door\b/gi, 'hand resting on the partially open door'],
  [/\bcloses the door\b/gi, 'hand resting on the nearly closed door'],
  [/\bputs down\b/gi, 'hand resting lightly on'],
  [/\bpicks up\b/gi, 'hand closed gently around'],
  [/\bsits down\b/gi, 'seated with posture settled'],
  [/\bstands up\b/gi, 'standing with weight grounded'],
  [/\bafter a moment,?\s*/gi, ''],
  [/\bsuddenly,?\s*/gi, ''],
  [/\bthen,?\s*/gi, ''],
];

const LEFTOVER_TEMPORAL_RE =
  /\b(then|suddenly|begins to|starts to|turns to|reaches for and|moves to|walks to|blinks|nods and|smiles and|after a moment)\b/i;

export const toFrozenStillProse = (text: string): { prose: string; warnings: PromptLintIssue[] } => {
  let prose = text.trim();
  for (const [pattern, replacement] of TEMPORAL_PHRASE_MAP) {
    prose = prose.replace(pattern, replacement);
  }
  prose = prose.replace(/\s{2,}/g, ' ').trim();
  const warnings: PromptLintIssue[] = [];
  if (LEFTOVER_TEMPORAL_RE.test(prose)) {
    warnings.push({
      ruleId: 'STILL_TEMPORAL_VERB_LEFT',
      severity: 'warning',
      message: 'Still prompt contains a temporal sequence verb; prefer a single static peakPoseSummary.',
    });
  }
  return { prose, warnings };
};

export const stripAspectRatioProse = (text: string): string => {
  return text
    .replace(/\bin\s+\d{1,2}:\d{1,2}\s*(?:aspect\s*ratio|format|frame)?\b/gi, '')
    .replace(/\baspect\s*ratio\s*[:=]?\s*\d{1,2}:\d{1,2}\b/gi, '')
    .replace(/\b\d{1,2}:\d{1,2}\b/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
};

export type FrozenLipState = {
  subjectKey: string;
  state: 'speaking-quiet' | 'speaking-emphatic' | 'lips-closed-listening' | 'lips-closed-silent';
  descriptor: string;
};

export const computeFrozenLipStateAt = (
  spokenLines: PromptContext['spokenLines'] = [],
  frozenSec: number,
  presentSubjectKeys: string[] = [],
): FrozenLipState[] => {
  const keys = new Set<string>(presentSubjectKeys);
  for (const line of spokenLines) {
    if (line.speakerRefId) keys.add(line.speakerRefId);
  }
  const results: FrozenLipState[] = [];
  for (const subjectKey of keys) {
    const active = spokenLines.find(
      (line) =>
        line.speakerRefId === subjectKey &&
        line.presentationInShot === 'speaker-on-camera' &&
        line.startSecInShot <= frozenSec &&
        frozenSec < line.endSecInShot,
    );
    if (active) {
      const vol = active.delivery?.volume;
      const emphatic = vol === 'firm-projected' || vol === 'loud-raised' || vol === 'shout';
      results.push({
        subjectKey,
        state: emphatic ? 'speaking-emphatic' : 'speaking-quiet',
        descriptor: emphatic
          ? 'lips parted open on an emphasized syllable, jaw engaged'
          : 'lips slightly parted mid-word speaking quietly',
      });
    } else if (spokenLines.length > 0) {
      results.push({
        subjectKey,
        state: 'lips-closed-listening',
        descriptor: 'lips closed and pressed gently together, listening',
      });
    } else {
      results.push({
        subjectKey,
        state: 'lips-closed-silent',
        descriptor: 'lips closed and relaxed',
      });
    }
  }
  return results;
};

export const hasKeyframePanelLabelViolation = (prompt: string): boolean => {
  return (
    /\b(?:label(?:ed|led)?|marked)\s+(?:each\s+panel\s+)?(?:only\s+)?S\d\b/i.test(prompt) ||
    /\bSHOT\s+\d+\s*:/i.test(prompt) ||
    /\bpanel\s+labels?\s*:/i.test(prompt)
  );
};

export const resolveStillMediumPhrase = (medium?: string): string => {
  const m = String(medium || '').toLowerCase().trim();
  if (!m || m === 'live-action' || m === 'photoreal') {
    return 'photorealistic naturalistic live-action photograph';
  }
  return `${medium} still frame`;
};

export const formatInImageTextClause = (inImageText?: string): string => {
  const trimmed = String(inImageText || '').trim();
  if (!trimmed) return '';
  return `Render the exact lettering "${trimmed}" clearly and accurately. No other text, captions, watermarks or logos beyond the specified lettering.`;
};

export type StillAssetTemplateKind =
  | 'character-sheet'
  | 'expression-sheet'
  | 'location-sheet'
  | 'style-frame'
  | 'scene-image'
  | 'storyboard-panel'
  | 'storyboard-grid'
  | 'exact-keyframe-first'
  | 'exact-keyframe-last';

export const compileStillAssetTemplate = (
  kind: StillAssetTemplateKind,
  opts: {
    subjectName?: string;
    subjectDescription?: string;
    locationDescription?: string;
    medium?: string;
    expressions?: Array<{ label: string; physicalDescription: string }>;
    panelSummaries?: string[];
    frozenPoseSummary?: string;
    lighting?: string;
    token?: string;
    inImageText?: string;
  },
): string => {
  const medium = resolveStillMediumPhrase(opts.medium);
  const tok = opts.token ? ` of ${opts.token}` : '';
  const exclusions = opts.inImageText
    ? formatInImageTextClause(opts.inImageText)
    : 'No speech bubbles, no subtitles, no captions, no text lettering anywhere in the image.';

  switch (kind) {
    case 'character-sheet':
      return `Clean character turnaround sheet${tok}: large neutral three-quarter portrait on the left alongside front full-body, side profile full-body, and back full-body views of ${opts.subjectName || 'the character'} (${opts.subjectDescription || 'exact approved appearance'}). Identical face, hairstyle, wardrobe, and body proportions across every view. Soft neutral studio lighting on a plain light-gray background. Small clean view labels only; no decorative text or props.`;
    case 'expression-sheet': {
      const exprs = (opts.expressions && opts.expressions.length > 0
        ? opts.expressions.slice(0, 4)
        : [
            { label: 'Neutral baseline', physicalDescription: 'relaxed jaw, closed lips, steady level eyes' },
            { label: 'Guarded listening', physicalDescription: 'slight inner brow lift, lips closed gently, focused gaze' },
            { label: 'Restrained hurt', physicalDescription: 'bright wet lower eyelid rims, chin subtly tense, closed mouth' },
            { label: 'Quiet resolve', physicalDescription: 'level brow, firm jaw, calm direct eyes' },
          ]
      )
        .map((e) => `${e.label} (${e.physicalDescription})`)
        .join('; ');
      return `Four large equally sized portrait panels in a 2x2 grid${tok} of the exact same person (${opts.subjectName || 'character'}). Identical hair, wardrobe, studio lighting, camera distance, and skin texture across all four panels. Expressions: ${exprs}. Preserve exact face shape, age, freckles or marks, hairline, and head proportions. No costume change, no different person, no scene background, no decorative text, no extreme caricature.`;
    }
    case 'location-sheet':
      return `Empty architectural location reference sheet${tok}: wide corner establishing view and reverse wide view from the doorway of ${opts.locationDescription || 'the interior set'}. Consistent wall geometry, window and door placements, furniture positions, practical lights, and surface materials across both views. ${opts.lighting || 'Consistent natural directional light.'} No people, no text, no stylistic redesign between views.`;
    case 'style-frame':
      return `Target ${medium} style frame: ${opts.locationDescription || opts.subjectDescription || 'mood and production design reference'}. ${opts.lighting || 'Controlled directional lighting.'} Focus on color palette, light behavior, material texture, and optical finish.`;
    case 'scene-image':
      return `Single clean ${medium} scene still: ${opts.frozenPoseSummary || opts.subjectDescription || ''}. ${opts.locationDescription || ''} ${opts.lighting || ''} Not a contact sheet, no storyboard border, no labels. ${exclusions}`.trim();
    case 'storyboard-panel':
      return `One clean cinematic storyboard panel (${medium}): ${opts.frozenPoseSummary || opts.subjectDescription || ''}. ${opts.locationDescription || ''} ${opts.lighting || ''} ${exclusions}`.trim();
    case 'storyboard-grid': {
      const panels = (opts.panelSummaries || []).slice(0, 6);
      const list = panels.map((s, i) => `S${i + 1}: ${s}`).join(' | ');
      return `Clean ${panels.length || 3}-panel storyboard grid showing approved characters and location consistently. Label each panel only with S1, S2${panels.length > 2 ? '...' : ''}. Panels: ${list}. Consistent eyelines, lighting, wardrobe, and prop placement across panels. No extra panels, no speech balloons, no explanatory paragraphs, no costume or prop changes.`;
    }
    case 'exact-keyframe-first':
      return `Single full-bleed ${medium}: ${opts.frozenPoseSummary || opts.subjectDescription || ''}. ${opts.locationDescription || ''} ${opts.lighting || ''} ${exclusions} ${EXACT_KEYFRAME_FIRST_SUFFIX}`.trim();
    case 'exact-keyframe-last':
      return `Single full-bleed ${medium}: ${opts.frozenPoseSummary || opts.subjectDescription || ''}. ${opts.locationDescription || ''} ${opts.lighting || ''} ${exclusions} ${EXACT_KEYFRAME_LAST_SUFFIX}`.trim();
  }
};

export const lintStillDialogueAndRatio = (
  prompt: string,
  profilePrefix: string,
  opts?: { inImageText?: string; expectedDialogue?: string[] },
): PromptLintIssue[] => {
  const issues: PromptLintIssue[] = [];
  if (/<d\b[^>]*>/i.test(prompt) || /<\/d>/i.test(prompt)) {
    issues.push({
      ruleId: `${profilePrefix}_STILL_DIALOGUE_LEAK`,
      severity: 'error',
      message: 'Still image prompts must never contain <d> dialogue tags.',
    });
  }
  if (/<Subject\s+\d+>/i.test(prompt)) {
    issues.push({
      ruleId: `${profilePrefix}_STILL_SUBJECT_TAG_LEAK`,
      severity: 'error',
      message: 'Still image prompts must never contain H3 <Subject N> tags.',
    });
  }
  const shielded = opts?.inImageText ? prompt.replace(opts.inImageText, '') : prompt;
  if (/\b\d{1,2}:\d{1,2}\b/.test(shielded)) {
    issues.push({
      ruleId: `${profilePrefix}_ASPECT_IN_PROMPT`,
      severity: 'warning',
      message: 'Remove aspect ratios from still prompt prose; pass aspectRatio via API parameter.',
    });
  }
  for (const line of opts?.expectedDialogue ?? []) {
    if (line && prompt.includes(line)) {
      issues.push({
        ruleId: `${profilePrefix}_SPOKEN_TEXT_IN_STILL`,
        severity: 'error',
        message: `Spoken dialogue "${line}" must not appear in a still image prompt.`,
      });
    }
  }
  return issues;
};

export const sortStillReferencesByRole = (
  refs: ReferenceItemForPrompt[],
  priorityOrder: PromptContext['references'] extends Array<infer _T> ? string[] : string[],
): ReferenceItemForPrompt[] => {
  const rank = (role: string) => {
    const idx = priorityOrder.indexOf(role);
    return idx >= 0 ? idx : priorityOrder.length;
  };
  return refs
    .map((ref, idx) => ({ ref, idx }))
    .sort((a, b) => rank(a.ref.role) - rank(b.ref.role) || a.idx - b.idx)
    .map((item) => item.ref);
};
