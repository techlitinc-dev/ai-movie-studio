import { buildStageContextPack } from '../contextPacks';
import { S5_SCENES_SCHEMA } from '../prompts/schemas';
import { estimateSpeechDuration } from '../scriptBlocks';
import type { DialogueLine, MoviePlan, SceneCard } from '../types';
import { DomainValidationError, type StageEngine } from './engineTypes';

export type S5Input = { sequenceId: string; beatIds?: string[] };

export type S5Output = {
  scenes: Array<{
    slugline: string;
    locationName: string;
    storyDay: number;
    sceneGoal: string;
    obstacle: string;
    valueAtStake: string;
    entryCharge: '+' | '-' | 'neutral';
    exitCharge: '+' | '-' | 'neutral';
    turnDescription: string;
    presentCharacterNames: string[];
    blocks: Array<{
      kind: 'action' | 'dialogue' | 'transition';
      text: string;
      speakerLabel?: string;
      parenthetical?: string;
      subtext?: string;
      tactic?: string;
    }>;
  }>;
};

export const S5ScenesEngine: StageEngine<S5Input, S5Output> = {
  id: 's5-scenes',
  defaultSlot: 'writer',
  freedomTier: 'medium',
  schemaName: 'S5ScenesOutput',
  schema: S5_SCENES_SCHEMA,
  skillNames: ['scene-screenplay-writer'],
  systemPrompt: (skillBodies) =>
    `${skillBodies.join('\n\n')}\n\nWrite playable scene cards with interleaved action/dialogue blocks. Respect entry knowledge and speaker idiolects. Output strict JSON matching S5ScenesOutput.`,
  buildContextPack: (plan, input, budget, deps) =>
    buildStageContextPack(plan, { sequenceId: input.sequenceId }, budget, deps, {
      p1Task: `Write scenes for sequence "${input.sequenceId}".`,
    }),
  validate: (raw) => {
    const out = raw as S5Output;
    if (!Array.isArray(out.scenes) || out.scenes.length === 0) {
      throw new DomainValidationError([{ path: 'scenes', message: 'At least one scene required.' }]);
    }
    return out;
  },
  apply: (draft: MoviePlan, output, input, _ctx, meta) => {
    const kept = draft.scenes.filter((s) => s.sequenceId !== input.sequenceId);
    const created: SceneCard[] = output.scenes.map((sc, sIdx) => {
      const sceneId = `scene-${input.sequenceId}-${sIdx + 1}`;
      const blocks: SceneCard['blocks'] = [];
      const dialogueLines: DialogueLine[] = [];

      sc.blocks.forEach((blk, bIdx) => {
        const blockId = `blk-${sceneId}-${bIdx + 1}`;
        if (blk.kind === 'dialogue') {
          const lineId = `line-${sceneId}-${bIdx + 1}`;
          const speakerLabel = (blk.speakerLabel || sc.presentCharacterNames[0] || 'SPEAKER').trim().toUpperCase();
          const line: DialogueLine = {
            id: lineId,
            sceneId,
            speakerRefId: `char-${speakerLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
            speakerLabel,
            channel: 'spoken-on-camera',
            surfaceText: blk.text,
            language: 'en',
            subtext: blk.subtext || '',
            tactic: blk.tactic || '',
            ...(typeof blk.parenthetical === 'string' && blk.parenthetical.trim() ? { parenthetical: blk.parenthetical.trim() } : {}),
            relationToPrevious: 'answers-directly',
            delivery: {
              volume: 'conversational',
              pace: 'normal',
              pitchDirection: 'level',
              emphasisWords: [],
              nonVerbals: [],
              pauseBeats: [],
            },
            timing: {
              estimatedDurationSec: estimateSpeechDuration(blk.text, 'en', 'normal'),
            },
            factIdsReferenced: [],
          } as unknown as DialogueLine;
          dialogueLines.push(line);
          blocks.push({
            id: blockId,
            kind: 'dialogue',
            lineId,
          } as unknown as SceneCard['blocks'][number]);
        } else {
          blocks.push({
            id: blockId,
            kind: blk.kind,
            text: blk.text,
          } as unknown as SceneCard['blocks'][number]);
        }
      });

      const sceneCard: SceneCard = {
        id: sceneId,
        sequenceId: input.sequenceId,
        orderKey: String(sIdx).padStart(5, '0'),
        slugline: sc.slugline,
        locationName: sc.locationName,
        storyDay: sc.storyDay || 1,
        sceneOwnerRefId: '',
        presentCharacterIds: sc.presentCharacterNames.map(
          (n) => `char-${n.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        ),
        characterObjectiveById: {},
        valueAtStake: sc.valueAtStake,
        entryCharge: sc.entryCharge,
        exitCharge: sc.exitCharge,
        sceneGoal: sc.sceneGoal,
        obstacle: sc.obstacle,
        surfaceTopic: sc.sceneGoal,
        realTopic: sc.valueAtStake,
        dialogueSceneType: 'argument',
        turnDescription: sc.turnDescription,
        beatIds: input.beatIds ?? [],
        blocks,
        dialogueLines,
        targetSeconds: 45,
        physicalExitByChar: {},
        continuityLocks: [],
        soundPlan: {
          locationAcousticId: sc.locationName.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
          roomTonePrompt: `Quiet ${sc.locationName.toLowerCase()} room tone`,
          foleyContacts: [],
          hardEffects: [],
          offscreenSounds: [],
          silenceDesign: '',
          musicFunction: 'none',
          unearnedScoreGuard: true,
        },
        builtAgainst: { ...meta.builtAgainst },
      } as unknown as SceneCard;

      return sceneCard;
    });

    draft.scenes = [...kept, ...created];
    const nodeId = `scene-batch:${input.sequenceId}`;
    draft.nodeBuiltAgainst[nodeId] = { ...meta.builtAgainst };
    return ['scenes', nodeId, ...created.map((s) => `scene:${s.id}`)];
  },
};
