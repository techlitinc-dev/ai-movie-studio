/**
 * Official 3-field MiniMax H3 Base prompt compiler (T2VA / I2VA / FL2VA).
 */

import { H3_OFFICIAL_PROMPT_GUIDE } from '../utils/h3PromptGuide';
import { compileDeliveryLeadIn, compilePostDialogueClause } from './deliveryPhrases';
import {
  assertDialogueInPrompt,
  auditH3MechanicalPrompt,
  buildH3DialogueTag,
  compileH3SoundSections,
  enforceConsecutiveH3Lines,
  formatH3CameraMotion,
} from './h3Common';
import type { CompiledMediaPrompt, PromptContext, PromptLintIssue, PromptProfile, PromptReferenceRole } from './types';

export const H3_I2VA_ALIGNMENT =
  'For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.';

export const formatH3Fl2vaAlignment = (durationSec: number): string => {
  const endSecFixed2 = durationSec.toFixed(2);
  return `How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot 1) aligns with the ${endSecFixed2}-second mark of the target video.`;
};

export const resolveH3Mode = (input: {
  backendKey: string;
  hostKind: 'fal' | 'higgsfield' | 'machgen' | 'official-api' | 'comfy';
  hasStartImage: boolean;
  hasEndImage: boolean;
  referenceCount: number;
  referenceRoles?: PromptReferenceRole[];
}): {
  mode: 'T2VA' | 'I2VA' | 'FL2VA' | 'L2VA' | 'Ref2VA';
  profileKind: 'ref2va' | 'base';
  conflict?: boolean;
  unsupportedOnCurrentHost?: boolean;
  notes: string[];
} => {
  const isRefEndpoint = /reference|ref2va|r2v/i.test(input.backendKey);
  const hasLooseRefs = input.referenceCount > 0 && (isRefEndpoint || !(input.referenceRoles ?? []).every((r) => r === 'start-frame' || r === 'end-frame'));

  if ((input.hasStartImage || input.hasEndImage) && hasLooseRefs && (input.hostKind === 'machgen' || input.hostKind === 'fal' || input.hostKind === 'official-api')) {
    return {
      mode: 'Ref2VA',
      profileKind: 'ref2va',
      conflict: true,
      notes: ['H3_FRAME_ROLE_CONFLICT: Choose I2VA/FL2VA (exact frames), Ref2VA (loose refs), or two-pass keyframe -> I2VA.'],
    };
  }
  if (isRefEndpoint || hasLooseRefs) {
    return { mode: 'Ref2VA', profileKind: 'ref2va', notes: [] };
  }
  if (input.hasStartImage && input.hasEndImage) {
    return { mode: 'FL2VA', profileKind: 'base', notes: [] };
  }
  if (input.hasStartImage) {
    return { mode: 'I2VA', profileKind: 'base', notes: [] };
  }
  if (input.hasEndImage) {
    const unreachable = input.hostKind === 'fal' || input.hostKind === 'higgsfield';
    return {
      mode: 'L2VA',
      profileKind: 'base',
      unsupportedOnCurrentHost: unreachable,
      notes: unreachable ? ['L2VA end-frame-only is unreachable on this host; generate an opening keyframe for FL2VA or use T2VA.'] : [],
    };
  }
  return { mode: 'T2VA', profileKind: 'base', notes: [] };
};

export const compileMiniMaxH3Base = (ctx: PromptContext): CompiledMediaPrompt => {
  const warnings: PromptLintIssue[] = [];
  const hasStart = Boolean(ctx.startFrameUrl || ctx.references?.some((r) => r.role === 'start-frame'));
  const hasEnd = Boolean(ctx.endFrameUrl || ctx.references?.some((r) => r.role === 'end-frame'));

  const parts: string[] = ['[Shot 1]'];
  if (hasStart && hasEnd) {
    parts.push('Begin precisely aligned with <Picture 1> as the first frame and resolve cleanly into <Picture 2> as the final frame.');
  } else if (hasStart) {
    parts.push('Begin precisely aligned with <Picture 1> as the first frame.');
  }
  if (ctx.framing) parts.push(`${ctx.framing.trim().replace(/\.$/, '')}.`);
  if (ctx.primaryAction) parts.push(`${ctx.primaryAction.trim().replace(/\.$/, '')}.`);
  if (ctx.ambientMotionInFrame) parts.push(`${ctx.ambientMotionInFrame.trim().replace(/\.$/, '')}.`);
  parts.push(formatH3CameraMotion(ctx));

  const audibleLines = enforceConsecutiveH3Lines(
    (ctx.spokenLines ?? []).filter((l) => l.channel !== 'mouthed-silent' && l.surfaceText.trim()),
  );
  const expectedDialogue: string[] = [];
  const speakerKeys: string[] = [];
  const vocalEventKinds: Array<'on-camera' | 'os' | 'vo'> = [];
  const speakerMap = new Map<string, string>();
  let nextS = 1;

  if (audibleLines.length === 0) {
    parts.push('No spoken dialogue. Everyone in frame keeps their lips completely closed.');
  } else {
    for (const line of audibleLines) {
      const sk = line.speakerRefId || line.speakerLabel;
      let tagId = speakerMap.get(sk);
      if (!tagId) {
        tagId = `(S${nextS++})`;
        speakerMap.set(sk, tagId);
      }
      const leadIn = compileDeliveryLeadIn({
        speakerLabel: line.speakerLabel,
        speakerIdTag: tagId,
        channel: line.channel,
        delivery: line.delivery,
        voicePromptLock: line.voicePromptLock,
        part: line.part,
      });
      const dlgTag = buildH3DialogueTag(line.language || 'en', line.surfaceText);
      const post = compilePostDialogueClause({ speakerLabel: line.speakerLabel, channel: line.channel, part: line.part });
      parts.push(`${leadIn} ${dlgTag}${post}`);
      expectedDialogue.push(line.surfaceText.normalize('NFC').trim());
      speakerKeys.push(sk);
      const ch = line.channel ?? 'spoken-on-camera';
      vocalEventKinds.push(ch === 'voiceover-V.O.' || ch === 'narration' || ch === 'inner-thought' ? 'vo' : 'on-camera');
    }
  }

  if (ctx.endPoseSummary) {
    parts.push(`Settle on final pose: ${ctx.endPoseSummary.trim().replace(/\.$/, '')}.`);
  }

  const { soundscape, music } = compileH3SoundSections(ctx);
  const alignmentLine =
    hasStart && hasEnd
      ? formatH3Fl2vaAlignment(ctx.durationSec || 6)
      : hasStart
        ? H3_I2VA_ALIGNMENT
        : '';
  const body = [
    `integrated_multimodal_description: ${parts.join(' ')}`,
    `overall_soundscape: ${soundscape}`,
    `non_diegetic_music: ${music}`,
  ].join('\n\n');
  const prompt = alignmentLine ? `${alignmentLine}\n\n${body}` : body;

  warnings.push(
    ...auditH3MechanicalPrompt(prompt, { format: 'base' }),
    ...assertDialogueInPrompt(prompt, expectedDialogue, { speakerKeys, vocalEventKinds }),
  );

  const orderedRefs = (ctx.references ?? []).filter((r) => r.role === 'start-frame' || r.role === 'end-frame').slice(0, 2);

  return {
    modelId: ctx.modelId,
    backendKey: ctx.modelId.toLowerCase().includes('machgen') ? 'h3-base-machgen' : 'h3-base-fal',
    prompt,
    expectedDialogue,
    orderedReferences: orderedRefs,
    referenceTokens: orderedRefs.map((_, i) => `<Picture ${i + 1}>`),
    h3Format: 'base',
    apiExtra: {
      prompt_expansion_mode: 'disabled',
      resolution: '768P',
    },
    warnings,
  };
};

export const h3BaseProfile: PromptProfile = {
  id: 'h3-base',
  kind: 'video',
  guide: H3_OFFICIAL_PROMPT_GUIDE,
  maxRefs: 2,
  match: (_modelId, backendKey) => backendKey === 'h3-base-fal' || backendKey === 'h3-base-machgen',
  compile: compileMiniMaxH3Base,
  lint: (prompt) => auditH3MechanicalPrompt(prompt, { format: 'base' }),
};
