import { defaultAmbientMotionForScene } from '../ambientDefaults';
import { buildStageContextPack } from '../contextPacks';
import { S7_SHOTS_SCHEMA } from '../prompts/schemas';
import { scheduleDialogueIntoShots } from '../shotsSchedule';
import type { MoviePlan, ShotPlanEntry } from '../types';
import { DomainValidationError, type StageEngine } from './engineTypes';

export type S7Input = { sequenceId: string; sceneIds?: string[] };

export type S7Output = {
  shots: Array<{
    sceneId: string;
    beatIds: string[];
    dialogueRole: string;
    targetDurationSec: number;
    scenePurpose: string;
    audienceInformation: string;
    pointOfView: string;
    startState: string;
    primaryAction: string;
    peakPoseSummary: string;
    endPoseSummary: string;
    performance: string;
    framing: string;
    subjectScreenPlacement: 'left-third' | 'center' | 'right-third';
    cameraKind: string;
    cameraAmplitude: 'minimal' | 'small' | 'medium' | 'large';
    cameraSpeed: 'very-slow' | 'slow' | 'steady' | 'brisk' | 'fast' | 'snap';
    cameraWhyMove: string;
    lighting: string;
    ambientMotionInFrame: string;
    sound: string;
    linkedLineIds: string[];
  }>;
};

export const S7ShotsEngine: StageEngine<S7Input, S7Output> = {
  id: 's7-shots',
  defaultSlot: 'planner',
  freedomTier: 'low',
  schemaName: 'S7ShotsOutput',
  schema: S7_SHOTS_SCHEMA,
  skillNames: ['shot-cinematography-director'],
  systemPrompt: (skillBodies) =>
    `${skillBodies.join('\n\n')}\n\nDesign explicit ShotContracts tying every shot to Beat motive, audience information, camera motivation, frozen peak pose, and ambient life for locked-off shots. Output strict JSON matching S7ShotsOutput.`,
  buildContextPack: (plan, input, budget, deps) =>
    buildStageContextPack(plan, { sequenceId: input.sequenceId, sceneIds: input.sceneIds }, budget, deps, {
      p1Task: `Plan shots for sequence "${input.sequenceId}".`,
    }),
  validate: (raw) => {
    const out = raw as S7Output;
    if (!Array.isArray(out.shots) || out.shots.length === 0) {
      throw new DomainValidationError([{ path: 'shots', message: 'At least one shot required.' }]);
    }
    return out;
  },
  apply: (draft: MoviePlan, output, input, _ctx, meta) => {
    const targetSceneIds = new Set(
      input.sceneIds?.length
        ? input.sceneIds
        : draft.scenes.filter((s) => s.sequenceId === input.sequenceId).map((s) => s.id),
    );
    const keptShots = draft.shots.filter((sh) => !targetSceneIds.has(sh.sceneId));
    const orderByScene = new Map<string, number>();

    const created: ShotPlanEntry[] = output.shots.map((sh, idx) => {
      const scene = draft.scenes.find((s) => s.id === sh.sceneId);
      const order = orderByScene.get(sh.sceneId) ?? 0;
      orderByScene.set(sh.sceneId, order + 1);
      const ambient =
        sh.ambientMotionInFrame?.trim() ||
        (sh.cameraKind === 'locked-off' && scene ? defaultAmbientMotionForScene(scene.slugline) : '');

      return {
        id: `shot-plan-${sh.sceneId}-${order + 1}`,
        shotPromptId: `sp-${sh.sceneId}-${order + 1}`,
        sceneId: sh.sceneId,
        orderInScene: order,
        targetDurationSec: Math.max(4, Math.min(15, Math.round(sh.targetDurationSec || 6))),
        contract: {
          shotId: `SH${String(idx + 1).padStart(2, '0')}`,
          sceneId: sh.sceneId,
          beatIds: sh.beatIds,
          scene_purpose: sh.scenePurpose,
          audienceInformation: sh.audienceInformation,
          pointOfView: sh.pointOfView,
          start_state: sh.startState,
          primary_action: sh.primaryAction,
          peakPoseSummary: sh.peakPoseSummary,
          endPoseSummary: sh.endPoseSummary,
          performance: sh.performance,
          framing: sh.framing,
          subjectScreenPlacement: sh.subjectScreenPlacement,
          camera: `${sh.cameraKind} (${sh.cameraWhyMove || 'hold framing'})`,
          cameraMotion: {
            kind: (sh.cameraKind || 'locked-off') as never,
            amplitude: sh.cameraAmplitude,
            speed: sh.cameraSpeed,
            whyMove: sh.cameraWhyMove,
          },
          lens_and_format_note: 'natural cinematic optics',
          environment: scene?.locationName || '',
          lighting: sh.lighting,
          ambientMotionInFrame: ambient,
          sound: sh.sound,
          dialogueSummary: '',
          duration_and_timing: `${Math.round(sh.targetDurationSec || 6)}s`,
          continuity_locks: [],
          acceptance_tests: [],
        },
        dialogueRole: sh.dialogueRole as ShotPlanEntry['dialogueRole'],
        spokenLines: [],
        linkedLineIds: Array.isArray(sh.linkedLineIds) ? [...sh.linkedLineIds] : [],
        soundSlice: {
          roomTonePrompt: scene?.soundPlan?.roomTonePrompt || 'Quiet natural room tone',
          foleyNotes: '',
          hardSfxNotes: '',
          voicePerspective: /close/i.test(sh.framing) ? 'close-mic-intimate' : 'natural-room',
          musicFunction: scene?.soundPlan?.musicFunction ?? 'none',
        },
        builtAgainst: { ...meta.builtAgainst },
      } as unknown as ShotPlanEntry;
    });

    draft.shots = [...keptShots, ...created];

    // Deterministically schedule dialogue into shots per affected scene.
    for (const scId of targetSceneIds) {
      const scene = draft.scenes.find((s) => s.id === scId);
      if (!scene) continue;
      const sceneShots = draft.shots.filter((sh) => sh.sceneId === scId);
      if (sceneShots.length === 0 || scene.dialogueLines.length === 0) continue;
      const scheduled = scheduleDialogueIntoShots(scene.dialogueLines, sceneShots, { audioMode: 'native-h3' });
      const scheduledById = new Map(scheduled.shots.map((sh) => [sh.id, sh]));
      draft.shots = draft.shots.map((sh) => scheduledById.get(sh.id) ?? sh);
    }

    const nodeId = `shot-plan-batch:${input.sequenceId}`;
    draft.nodeBuiltAgainst[nodeId] = { ...meta.builtAgainst };
    return ['shots', nodeId];
  },
};
