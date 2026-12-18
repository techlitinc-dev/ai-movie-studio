/**
 * Stage S8 — Deterministic Timed Animatic builder (zero LLM calls).
 * Computes baseline shot order, total duration, dialogue audio hashes, and room-tone spans.
 */

import type { AnimaticBuildState, MoviePlan } from '../types';

export const buildAnimaticTimeline = (plan: MoviePlan): AnimaticBuildState => {
  const sceneIndex = new Map(plan.scenes.map((s, idx) => [s.id, idx]));
  const orderedShots = [...plan.shots].sort((a, b) => {
    const sa = sceneIndex.get(a.sceneId) ?? 9999;
    const sb = sceneIndex.get(b.sceneId) ?? 9999;
    return sa - sb || a.orderInScene - b.orderInScene;
  });

  const baselineShotOrder = orderedShots.map((sh) => ({
    shotPlanEntryId: sh.id,
    shotPromptId: sh.shotPromptId,
    durationSec: sh.targetDurationSec,
    beatIds: sh.contract.beatIds ?? [],
  }));

  const baselineTotalDurationSec = Number(
    baselineShotOrder.reduce((sum, s) => sum + s.durationSec, 0).toFixed(2),
  );

  const dialogAudioHashes: Record<string, string> = {};
  for (const scene of plan.scenes) {
    for (const line of scene.dialogueLines) {
      if (line.audio?.generatedForHash) {
        dialogAudioHashes[line.id] = line.audio.generatedForHash;
      }
    }
  }

  return {
    builtAt: new Date().toISOString(),
    baselineShotOrder,
    baselineTotalDurationSec,
    dialogAudioHashes,
    roomToneAssetIds: plan.animatic?.roomToneAssetIds ?? {},
    musicCueRanges: plan.animatic?.musicCueRanges ?? [],
    lastPreviewMediaId: plan.animatic?.lastPreviewMediaId,
  } as unknown as AnimaticBuildState;
};
