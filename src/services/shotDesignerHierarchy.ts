import type {
  MovieAct,
  SceneWallSceneCard,
  SceneWallState,
  ShotPrompt,
} from '../types.ts';
import { actForScene, createMovieActs } from '../utils/movieHierarchy.ts';

export type ShotDesignerScene = {
  id: string;
  sceneNumber: number;
  actId: string;
  label: string;
  order: number;
  parked: boolean;
  sceneCard?: SceneWallSceneCard;
  shots: ShotPrompt[];
};

export type ShotDesignerAct = {
  act: MovieAct;
  scenes: ShotDesignerScene[];
};

export type ShotDesignerHierarchy = {
  acts: ShotDesignerAct[];
  unlinkedShots: ShotPrompt[];
  diagnostics: string[];
};

const byShotOrder = (a: ShotPrompt, b: ShotPrompt) =>
  (a.sceneShotNumber ?? a.shot) - (b.sceneShotNumber ?? b.shot) || a.shot - b.shot;

export const buildShotDesignerHierarchy = (input: {
  shotPrompts: ShotPrompt[];
  sceneWallState?: SceneWallState | null;
}): ShotDesignerHierarchy => {
  const shots = [...input.shotPrompts].sort((a, b) => a.shot - b.shot);
  const wallScenes = input.sceneWallState?.scenes || [];
  const sceneNumbers = Array.from(new Set([
    ...wallScenes.map((scene) => scene.sceneNumber),
    ...shots.map((shot) => shot.sceneNumber).filter((value): value is number => Number.isFinite(value)),
  ])).sort((a, b) => a - b);
  const acts = input.sceneWallState?.acts?.length
    ? [...input.sceneWallState.acts].sort((a, b) => a.index - b.index)
    : createMovieActs(Math.max(1, ...sceneNumbers));
  const orderedWallScenes = [...wallScenes].sort((a, b) => a.order - b.order || a.sceneNumber - b.sceneNumber);
  const sceneCards: SceneWallSceneCard[] = orderedWallScenes.length
    ? orderedWallScenes
    : sceneNumbers.map((sceneNumber) => ({
        id: `scene-number:${sceneNumber}`,
        sceneNumber,
        sceneCode: `SC${String(sceneNumber).padStart(3, '0')}`,
        order: sceneNumber,
        slugline: shots.find((shot) => shot.sceneNumber === sceneNumber)?.sceneSlugline || `Scene ${sceneNumber}`,
        shotCards: [],
      } satisfies SceneWallSceneCard));
  const sceneIdsByShot = new Map<number, SceneWallSceneCard[]>();
  for (const scene of sceneCards) {
    const linked = new Set([
      ...(scene.linkedShotNumbers || []),
      ...(scene.shotCards || []).map((card) => card.linkedShotNumber).filter((value): value is number => Number.isFinite(value)),
    ]);
    for (const shotNumber of linked) {
      const list = sceneIdsByShot.get(shotNumber) || [];
      list.push(scene);
      sceneIdsByShot.set(shotNumber, list);
    }
  }

  const canonicalSceneByShot = new Map<number, SceneWallSceneCard>();
  const diagnostics: string[] = [];
  const unlinkedShots: ShotPrompt[] = [];
  for (const shot of shots) {
    const explicit = sceneIdsByShot.get(shot.shot) || [];
    if (explicit.length > 1) diagnostics.push(`Shot ${shot.shot} is linked to ${explicit.length} scenes; ${explicit[0].sceneCode} is used on the board.`);
    const metadataScene = shot.sceneNumber !== undefined
      ? sceneCards.find((scene) => scene.sceneNumber === shot.sceneNumber)
      : undefined;
    const selected = explicit[0] || metadataScene;
    if (selected) canonicalSceneByShot.set(shot.shot, selected);
    else unlinkedShots.push(shot);
  }

  const resultActs: ShotDesignerAct[] = acts.map((act) => ({
    act,
    scenes: sceneCards
      .filter((scene) => {
        if (scene.actId) return scene.actId === act.id;
        const sceneShots = shots.filter((shot) => canonicalSceneByShot.get(shot.shot)?.id === scene.id);
        const shotAct = sceneShots.map((shot) => shot.actNumber).find(Number.isFinite);
        if (shotAct) return act.index === shotAct;
        return actForScene(acts, scene.sceneNumber)?.id === act.id;
      })
      .map((scene) => {
        const sceneShots = shots
          .filter((shot) => canonicalSceneByShot.get(shot.shot)?.id === scene.id)
          .sort(byShotOrder);
        const shotAct = sceneShots.map((shot) => shot.actNumber).find(Number.isFinite);
        const actId = scene.actId || (shotAct ? acts.find((entry) => entry.index === shotAct)?.id : undefined)
          || actForScene(acts, scene.sceneNumber)?.id || acts[0]?.id || 'act-1';
        return {
          id: scene.id,
          sceneNumber: scene.sceneNumber,
          actId,
          label: `${scene.sceneCode || `Scene ${scene.sceneNumber}`} · ${scene.slugline}`,
          order: scene.order,
          parked: scene.parked === true,
          sceneCard: wallScenes.length ? scene : undefined,
          shots: sceneShots,
        };
      })
      .sort((a, b) => a.order - b.order || a.sceneNumber - b.sceneNumber),
  }));

  const assignedSceneIds = new Set(resultActs.flatMap((act) => act.scenes.map((scene) => scene.id)));
  const missingScenes = sceneCards.filter((scene) => !assignedSceneIds.has(scene.id));
  if (missingScenes.length && resultActs[0]) {
    resultActs[0].scenes.push(...missingScenes.map((scene) => ({
      id: scene.id,
      sceneNumber: scene.sceneNumber,
      actId: resultActs[0].act.id,
      label: `${scene.sceneCode} · ${scene.slugline}`,
      order: scene.order,
      parked: scene.parked === true,
      sceneCard: wallScenes.length ? scene : undefined,
      shots: shots.filter((shot) => canonicalSceneByShot.get(shot.shot)?.id === scene.id).sort(byShotOrder),
    })));
  }

  return { acts: resultActs, unlinkedShots, diagnostics };
};


export type ShotDesignerHierarchyFilter = {
  actId?: string;
  sceneNumber?: number;
};

export const filterShotDesignerHierarchy = (
  hierarchy: ShotDesignerHierarchy,
  filter: ShotDesignerHierarchyFilter,
): ShotDesignerHierarchy => ({
  ...hierarchy,
  acts: hierarchy.acts
    .filter((act) => !filter.actId || act.act.id === filter.actId)
    .map((act) => ({
      ...act,
      scenes: act.scenes.filter((scene) => filter.sceneNumber === undefined || scene.sceneNumber === filter.sceneNumber),
    })),
  unlinkedShots: !filter.actId && filter.sceneNumber === undefined ? hierarchy.unlinkedShots : [],
});
