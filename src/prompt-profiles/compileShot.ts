/**
 * High-level adapter: compile a MoviePlan ShotPlanEntry for any target model ID.
 */

import type { MoviePlan, ShotPlanEntry } from '../planning/types';
import { compilePromptForModel } from './index';
import type { CompiledMediaPrompt, PromptContext, ReferenceItemForPrompt } from './types';

export type CompileShotDeps = {
  references?: ReferenceItemForPrompt[];
  medium?: string;
  aspectRatio?: string;
  durationSec?: number;
  startFrameUrl?: string;
  endFrameUrl?: string;
  inImageText?: string;
  variantHint?: 'multiangle' | 'edit' | 't2i';
};

export const buildPromptContextFromPlanShot = (
  modelId: string,
  plan: MoviePlan,
  entry: ShotPlanEntry,
  kind: 'video' | 'image' = 'video',
  deps: CompileShotDeps = {},
): PromptContext => {
  const scene = plan.scenes.find((s) => s.id === entry.sceneId);
  const lineById = new Map((scene?.dialogueLines ?? []).map((l) => [l.id, l]));

  const spokenLines = entry.spokenLines.map((ref) => {
    const line = lineById.get(ref.dialogueLineId);
    return {
      ...ref,
      surfaceText: line?.surfaceText ?? ref.surfaceText,
      language: line?.language ?? 'en',
      delivery: line?.delivery,
      channel: line?.channel,
    };
  });

  const resolvedRefs: ReferenceItemForPrompt[] = deps.references ?? [];
  const locationName = scene?.locationName || scene?.slugline;

  return {
    kind,
    modelId,
    durationSec: deps.durationSec ?? entry.targetDurationSec,
    aspectRatio: deps.aspectRatio ?? '16:9',
    medium: deps.medium ?? 'live-action',
    sceneOverview: scene?.sceneGoal || scene?.slugline,
    locationName,
    environment: scene?.slugline,
    lighting: entry.contract.lighting,
    framing: entry.contract.framing,
    primaryAction: entry.contract.primary_action,
    startState: entry.contract.start_state,
    endState: entry.contract.endPoseSummary,
    peakPoseSummary: entry.contract.peakPoseSummary,
    endPoseSummary: entry.contract.endPoseSummary,
    ambientMotionInFrame: entry.contract.ambientMotionInFrame,
    cameraMotion: entry.contract.cameraMotion,
    roomTonePrompt: entry.soundSlice?.roomTonePrompt,
    foleyNotes: entry.soundSlice?.foleyNotes,
    hardSfxNotes: entry.soundSlice?.hardSfxNotes,
    musicFunction: entry.soundSlice?.musicFunction,
    spokenLines,
    references: resolvedRefs,
    startFrameUrl: deps.startFrameUrl,
    endFrameUrl: deps.endFrameUrl,
    inImageText: deps.inImageText,
    variantHint: deps.variantHint,
    shotEntry: entry,
  };
};

export const compileShotForModel = (
  modelId: string,
  plan: MoviePlan,
  entry: ShotPlanEntry,
  deps: CompileShotDeps = {},
  kind: 'video' | 'image' = 'video',
): CompiledMediaPrompt => {
  const ctx = buildPromptContextFromPlanShot(modelId, plan, entry, kind, deps);
  return compilePromptForModel(modelId, ctx);
};
