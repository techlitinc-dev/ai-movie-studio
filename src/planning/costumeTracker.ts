/**
 * Pure costume/prop continuity tracker across ordered scenes & shots.
 */

import type { MoviePlan, SceneCard, ShotPlanEntry } from './types';

export type CostumeStateEntry = {
  characterId: string;
  sceneId: string;
  sceneIndex: number;
  wardrobeState: string;
  changedFromPrevious: boolean;
  previousWardrobeState?: string;
};

export type ContinuityWarning = {
  code: 'COSTUME_JUMP_UNMARKED' | 'PROP_MISSING_IN_SCENE';
  sceneId: string;
  characterId?: string;
  propId?: string;
  message: string;
};

export const buildCostumeTimeline = (
  plan: MoviePlan,
): Map<string, CostumeStateEntry[]> => {
  const byCharacter = new Map<string, CostumeStateEntry[]>();
  const lastState = new Map<string, string>();

  plan.scenes.forEach((scene: SceneCard, sceneIndex: number) => {
    const wardrobeByChar = (scene as { wardrobeStateByCharacterId?: Record<string, string> })
      .wardrobeStateByCharacterId;
    if (!wardrobeByChar) return;
    for (const [characterId, rawState] of Object.entries(wardrobeByChar)) {
      const wardrobeState = rawState.trim();
      if (!wardrobeState) continue;
      const previous = lastState.get(characterId);
      const changed = previous !== undefined && previous !== wardrobeState;
      const list = byCharacter.get(characterId) ?? [];
      list.push({
        characterId,
        sceneId: scene.id,
        sceneIndex,
        wardrobeState,
        changedFromPrevious: changed,
        ...(changed ? { previousWardrobeState: previous } : {}),
      });
      byCharacter.set(characterId, list);
      lastState.set(characterId, wardrobeState);
    }
  });

  return byCharacter;
};

export const resolveActiveWardrobeForShot = (
  plan: MoviePlan,
  shot: ShotPlanEntry,
  characterId: string,
): string | undefined => {
  const sceneIdx = plan.scenes.findIndex((s) => s.id === shot.sceneId);
  if (sceneIdx < 0) return undefined;
  for (let i = sceneIdx; i >= 0; i -= 1) {
    const scene = plan.scenes[i] as SceneCard & {
      wardrobeStateByCharacterId?: Record<string, string>;
    };
    const state = scene.wardrobeStateByCharacterId?.[characterId];
    if (state && state.trim()) return state.trim();
  }
  return undefined;
};

export const detectCostumeContinuityWarnings = (plan: MoviePlan): ContinuityWarning[] => {
  const warnings: ContinuityWarning[] = [];
  const timeline = buildCostumeTimeline(plan);

  for (const [characterId, entries] of timeline.entries()) {
    for (let i = 1; i < entries.length; i += 1) {
      const prev = entries[i - 1];
      const curr = entries[i];
      if (!curr.changedFromPrevious) continue;
      const prevScene = plan.scenes[prev.sceneIndex];
      const currScene = plan.scenes[curr.sceneIndex];
      const sameContinuousTime =
        Boolean(prevScene?.locationName) &&
        prevScene.locationName === currScene?.locationName &&
        prevScene.storyDay === currScene?.storyDay &&
        (currScene?.elapsedMinutesFromPrevScene === 0 || /CONTINUOUS/i.test(currScene?.slugline || ''));
      if (sameContinuousTime) {
        warnings.push({
          code: 'COSTUME_JUMP_UNMARKED',
          sceneId: curr.sceneId,
          characterId,
          message: `Wardrobe changed from "${prev.wardrobeState}" to "${curr.wardrobeState}" during a CONTINUOUS scene at the same location.`,
        });
      }
    }
  }

  return warnings;
};
