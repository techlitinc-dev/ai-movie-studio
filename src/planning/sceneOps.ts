/**
 * Non-destructive scene operations preserving all DialogueLine IDs and audio references.
 */

import { produceCopyOnWrite } from './copyOnWrite';
import type { MoviePlan } from './types';

export const mergeScenesInPlan = (
  plan: MoviePlan,
  sourceSceneId: string,
  targetSceneId: string,
): MoviePlan => {
  if (sourceSceneId === targetSceneId) return plan;
  return produceCopyOnWrite(plan, (draft) => {
    const srcIdx = draft.scenes.findIndex((s) => s.id === sourceSceneId);
    const dstIdx = draft.scenes.findIndex((s) => s.id === targetSceneId);
    if (srcIdx < 0 || dstIdx < 0) return;

    const src = draft.scenes[srcIdx];
    const dst = draft.scenes[dstIdx];
    dst.beatIds = Array.from(new Set([...dst.beatIds, ...src.beatIds]));
    dst.presentCharacterIds = Array.from(new Set([...dst.presentCharacterIds, ...src.presentCharacterIds]));
    dst.blocks = [...dst.blocks, ...src.blocks];
    dst.dialogueLines = [
      ...dst.dialogueLines,
      ...src.dialogueLines.map((l) => ({ ...l, sceneId: dst.id })),
    ];
    dst.archivedDialogueLines = [
      ...(dst.archivedDialogueLines ?? []),
      ...(src.archivedDialogueLines ?? []),
    ];
    dst.targetSeconds = dst.targetSeconds + src.targetSeconds;

    for (const shot of draft.shots) {
      if (shot.sceneId === src.id) {
        shot.sceneId = dst.id;
      }
    }

    draft.archivedScenes = [...(draft.archivedScenes ?? []), src];
    draft.scenes.splice(srcIdx, 1);
  });
};

export const archiveSceneInPlan = (plan: MoviePlan, sceneId: string): MoviePlan => {
  return produceCopyOnWrite(plan, (draft) => {
    const idx = draft.scenes.findIndex((s) => s.id === sceneId);
    if (idx < 0) return;
    const [removed] = draft.scenes.splice(idx, 1);
    draft.archivedScenes = [...(draft.archivedScenes ?? []), removed];
  });
};

export const restoreArchivedSceneInPlan = (plan: MoviePlan, sceneId: string): MoviePlan => {
  return produceCopyOnWrite(plan, (draft) => {
    const list = draft.archivedScenes ?? [];
    const idx = list.findIndex((s) => s.id === sceneId);
    if (idx < 0) return;
    const [restored] = list.splice(idx, 1);
    draft.scenes.push(restored);
  });
};
