import { buildStageContextPack } from '../contextPacks';
import { S3_CHARACTER_SCHEMA } from '../prompts/schemas';
import type { MoviePlan } from '../types';
import { DomainValidationError, type StageEngine } from './engineTypes';

export type S3Input = { focusCharacterNames?: string[] };

export type S3Output = {
  characters: Array<{
    name: string;
    speakerLabel: string;
    description: string;
    coreWant: string;
    defenseMechanism: string;
    voiceBaseline: string;
    neverSayList: string[];
    signaturePhrases?: string[];
    dominantHand?: string;
    restingFace?: string;
  }>;
};

export const S3CharactersEngine: StageEngine<S3Input, S3Output> = {
  id: 's3-characters',
  defaultSlot: 'writer',
  freedomTier: 'medium',
  schemaName: 'S3CharactersOutput',
  schema: S3_CHARACTER_SCHEMA,
  skillNames: ['character-performance-director'],
  systemPrompt: (skillBodies) =>
    `${skillBodies.join('\n\n')}\n\nCreate distinct character acting profiles and unique speakerLabels with zero collisions. Output strict JSON matching S3CharactersOutput.`,
  buildContextPack: (plan, input, budget, deps) =>
    buildStageContextPack(plan, {}, budget, deps, {
      p1Task: `Draft character acting bibles and idiolects.${input.focusCharacterNames?.length ? ` Focus on: ${input.focusCharacterNames.join(', ')}` : ''}`,
    }),
  validate: (raw) => {
    const out = raw as S3Output;
    const seen = new Set<string>();
    const issues: Array<{ path: string; message: string }> = [];
    for (const [idx, ch] of (out.characters ?? []).entries()) {
      const key = ch.speakerLabel.trim().toUpperCase();
      if (seen.has(key)) {
        issues.push({ path: `characters[${idx}].speakerLabel`, message: `Duplicate speakerLabel "${ch.speakerLabel}".` });
      }
      seen.add(key);
    }
    if (issues.length > 0) throw new DomainValidationError(issues);
    return out;
  },
  apply: (draft: MoviePlan, output, _input, _ctx, meta) => {
    for (const ch of output.characters) {
      const refId = `char-${ch.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      if (!draft.characterOrder.includes(refId)) {
        draft.characterOrder.push(refId);
      }
      const existing = draft.rightsLedger.find((r) => r.id === `rights-${refId}`);
      if (!existing) {
        draft.rightsLedger.push({
          id: `rights-${refId}`,
          subjectLabel: ch.name,
          subjectType: 'likeness',
          sourceType: 'original-fiction',
          requiresClearance: false,
          clearedByHuman: false,
        });
      }
    }
    draft.nodeBuiltAgainst['s3-characters'] = { ...meta.builtAgainst };
    return ['characters'];
  },
};
