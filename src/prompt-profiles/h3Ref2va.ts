/**
 * Official 6-section MiniMax H3 Ref2VA prompt compiler.
 */

import { H3_OFFICIAL_PROMPT_GUIDE } from '../utils/h3PromptGuide';
import { compileDeliveryLeadIn, compilePostDialogueClause } from './deliveryPhrases';
import {
  assertDialogueInPrompt,
  auditH3MechanicalPrompt,
  buildH3DialogueTag,
  buildH3Ref2VaManifest,
  compileH3SoundSections,
  enforceConsecutiveH3Lines,
  formatH3CameraMotion,
  formatH3Timestamp,
} from './h3Common';
import type { CompiledMediaPrompt, PromptContext, PromptLintIssue, PromptProfile } from './types';

export const compileMiniMaxH3Ref2Va = (ctx: PromptContext): CompiledMediaPrompt => {
  const isMachgen = ctx.modelId.toLowerCase().includes('machgen');
  const manifest = buildH3Ref2VaManifest(ctx, { maxRefs: 9, machgenHandles: isMachgen });
  const warnings: PromptLintIssue[] = [];

  const allLines = ctx.spokenLines ?? [];
  const audibleLines = enforceConsecutiveH3Lines(
    allLines.filter((l) => l.channel !== 'mouthed-silent' && l.delivery?.volume !== 'silent-mouth-only' && l.surfaceText.trim()),
  );
  const hasMouthedSilent = allLines.some((l) => l.channel === 'mouthed-silent' || l.delivery?.volume === 'silent-mouth-only');

  const speakerTagByKey = new Map<string, string>();
  let nextSpeakerNum = 1;
  const getSpeakerTag = (key: string): string => {
    let tag = speakerTagByKey.get(key);
    if (!tag) {
      tag = `(S${nextSpeakerNum++})`;
      speakerTagByKey.set(key, tag);
    }
    return tag;
  };

  const sceneOverview = (
    ctx.sceneOverview ||
    `${ctx.environment || ctx.locationName || 'Natural cinematic location'}. ${ctx.lighting || 'Natural motivated lighting'}. ${ctx.medium || 'Photoreal live-action cinematography'}.`
  ).trim();

  const detailParts: string[] = ['[Shot 1]'];
  if (ctx.framing) detailParts.push(`${ctx.framing.trim().replace(/\.$/, '')}.`);
  if (ctx.startState) detailParts.push(`${ctx.startState.trim().replace(/\.$/, '')}.`);
  if (ctx.primaryAction) detailParts.push(`${ctx.primaryAction.trim().replace(/\.$/, '')}.`);
  if (ctx.ambientMotionInFrame) detailParts.push(`${ctx.ambientMotionInFrame.trim().replace(/\.$/, '')}.`);
  detailParts.push(formatH3CameraMotion(ctx));

  const expectedDialogue: string[] = [];
  const speakerKeys: string[] = [];
  const vocalEventKinds: Array<'on-camera' | 'os' | 'vo'> = [];

  if (audibleLines.length === 0) {
    if (hasMouthedSilent) {
      detailParts.push('The character mouths a few silent syllables with no voice heard, then presses lips closed.');
    }
    detailParts.push('No spoken dialogue. Everyone in frame keeps their lips completely closed; only breathing and small natural facial movements are visible.');
  } else {
    // Check multi-turn H3 risk.
    const distinctKeys = new Set(audibleLines.map((l) => l.speakerRefId || l.speakerLabel));
    let transitions = 0;
    for (let i = 1; i < audibleLines.length; i += 1) {
      const prevK = audibleLines[i - 1].speakerRefId || audibleLines[i - 1].speakerLabel;
      const curK = audibleLines[i].speakerRefId || audibleLines[i].speakerLabel;
      if (prevK !== curK) transitions += 1;
    }
    if (distinctKeys.size > 2 || transitions >= 2) {
      warnings.push({
        ruleId: transitions >= 3 ? 'H3_ALTERNATION_RISK' : 'H3_MULTI_TURN_RISK',
        severity: transitions >= 3 && ctx.strictH3Pilot ? 'error' : 'warning',
        message: `Clip has ${audibleLines.length} vocal lines across ${distinctKeys.size} speaker(s); recommend 1 line or A→B turns per H3 clip.`,
      });
    }

    audibleLines.forEach((line, idx) => {
      const sk = line.speakerRefId || line.speakerLabel;
      const speakerIdTag = getSpeakerTag(sk);
      const subjectRef = manifest.subjectLabelByKey.get(sk) ?? line.speakerLabel;
      const tsPrefix = idx > 0 && line.startSecInShot > audibleLines[idx - 1].endSecInShot + 0.4 ? `At ${formatH3Timestamp(line.startSecInShot)}, ` : '';
      const leadIn = compileDeliveryLeadIn({
        speakerLabel: subjectRef,
        speakerIdTag,
        channel: line.channel,
        delivery: line.delivery,
        voicePromptLock: line.voicePromptLock,
        part: line.part,
      });
      const tag = buildH3DialogueTag(line.language || 'en', line.surfaceText);
      const post = compilePostDialogueClause({
        speakerLabel: subjectRef,
        channel: line.channel,
        part: line.part,
      });
      detailParts.push(`${tsPrefix}${leadIn} ${tag}${post}`);

      expectedDialogue.push(line.surfaceText.normalize('NFC').trim());
      speakerKeys.push(sk);
      const ch = line.channel ?? 'spoken-on-camera';
      vocalEventKinds.push(
        ch === 'voiceover-V.O.' || ch === 'narration' || ch === 'inner-thought'
          ? 'vo'
          : ch === 'offscreen-present-O.S.'
            ? 'os'
            : 'on-camera',
      );
    });
  }

  const { soundscape, music } = compileH3SoundSections(ctx);
  const subjectDefsBody =
    manifest.subjectDefinitions.length > 0
      ? manifest.subjectDefinitions.join('\n')
      : 'No external subject image references attached.';
  const retentionBody =
    manifest.retentionLines.length > 0
      ? manifest.retentionLines.join('\n')
      : 'Maintain natural visual consistency across the clip.';

  const prompt = [
    `subject_definitions:\n${subjectDefsBody}`,
    `summary:\n${sceneOverview}`,
    `retention_analysis:\n${retentionBody}`,
    `detailed_description:\n${detailParts.join(' ')}`,
    `overall_soundscape:\n${soundscape}`,
    `non_diegetic_music:\n${music}`,
  ].join('\n\n');

  const mechIssues = auditH3MechanicalPrompt(prompt, { format: 'ref2va' });
  const dlgIssues = assertDialogueInPrompt(prompt, expectedDialogue, { speakerKeys, vocalEventKinds });
  warnings.push(...mechIssues, ...dlgIssues);

  return {
    modelId: ctx.modelId,
    backendKey: isMachgen ? 'h3-ref2va-machgen' : 'h3-ref2va-fal',
    prompt,
    expectedDialogue,
    orderedReferences: manifest.orderedReferences,
    referenceTokens: manifest.orderedReferences.map((_, i) => `<Picture ${i + 1}>`),
    h3Format: 'ref2va',
    apiExtra: {
      prompt_expansion_mode: 'disabled',
      resolution: '768P',
    },
    warnings,
  };
};

export const h3Ref2vaProfile: PromptProfile = {
  id: 'h3-ref2va',
  kind: 'video',
  guide: H3_OFFICIAL_PROMPT_GUIDE,
  maxRefs: 9,
  match: (_modelId, backendKey) => backendKey === 'h3-ref2va-fal' || backendKey === 'h3-ref2va-machgen',
  compile: compileMiniMaxH3Ref2Va,
  lint: (prompt) => auditH3MechanicalPrompt(prompt, { format: 'ref2va' }),
};
