import type {
  ShotDesignerCanvasState,
  ShotPrompt,
} from '../types.ts';
import { getShotDesignerTimeline, hasShotDesignerBeats } from './shotDesigner.ts';
import type { ShotDesignerHierarchy, ShotDesignerScene } from './shotDesignerHierarchy.ts';

export type ShotDesignerCanvasNode = {
  id: string;
  kind: 'act' | 'scene' | 'shot' | 'beat';
  entityId: string;
  position: { x: number; y: number };
  actId?: string;
  sceneId?: string;
  shotNumber?: number;
  beatId?: string;
};

export type ShotDesignerCanvasEdge = {
  id: string;
  source: string;
  target: string;
  kind: 'hierarchy' | 'transition';
  shotNumber?: number;
  fromBeatId?: string;
};

export type ShotDesignerCanvasModel = {
  nodes: ShotDesignerCanvasNode[];
  edges: ShotDesignerCanvasEdge[];
};

export type ShotDesignerCanvasBuildOptions = {
  hierarchy: ShotDesignerHierarchy;
  positions?: Record<string, { x: number; y: number }>;
  collapsedActIds?: string[];
  collapsedSceneIds?: string[];
  showEmptyScenes: boolean;
  showParkedScenes: boolean;
};

export const normalizeShotDesignerCanvas = (raw: unknown): ShotDesignerCanvasState => {
  const input = raw && typeof raw === 'object' ? raw as Partial<ShotDesignerCanvasState> : {};
  const positions = Object.fromEntries(Object.entries(input.positions || {})
    .filter(([, position]) => Number.isFinite(position?.x) && Number.isFinite(position?.y))
    .map(([id, position]) => [id, { x: Number(position.x), y: Number(position.y) }]));
  const viewport = input.viewport && Number.isFinite(input.viewport.x) && Number.isFinite(input.viewport.y)
    ? {
        x: Number(input.viewport.x),
        y: Number(input.viewport.y),
        zoom: Math.min(4, Math.max(0.1, Number(input.viewport.zoom) || 1)),
      }
    : undefined;
  return {
    version: 1,
    positions,
    ...(viewport ? { viewport } : {}),
    collapsedActIds: Array.isArray(input.collapsedActIds) ? input.collapsedActIds.filter((id): id is string => typeof id === 'string') : [],
    collapsedSceneIds: Array.isArray(input.collapsedSceneIds) ? input.collapsedSceneIds.filter((id): id is string => typeof id === 'string') : [],
    ...(typeof input.updatedAt === 'string' ? { updatedAt: input.updatedAt } : {}),
  };
};

export const reconcileCanvasPositions = (
  positions: Record<string, { x: number; y: number }>,
  validIds: Set<string>,
): Record<string, { x: number; y: number }> => Object.fromEntries(
  Object.entries(positions).filter(([id]) => validIds.has(id)),
);

export const getShotDesignerStats = (shots: ShotPrompt[]) => {
  const shotList = Array.isArray(shots) ? shots : [];
  let totalBeats = 0;
  let readyBeats = 0;
  let errorBeats = 0;
  let totalDuration = 0;
  let uninitializedShots = 0;
  let videoReadyShots = 0;
  for (const shot of shotList) {
    if (shot.videoUrl) videoReadyShots += 1;
    if (!hasShotDesignerBeats(shot.shotDesigner)) {
      uninitializedShots += 1;
      continue;
    }
    totalBeats += shot.shotDesigner.beats.length;
    readyBeats += shot.shotDesigner.beats.filter((beat) => Boolean(beat.imageUrl)).length;
    errorBeats += shot.shotDesigner.beats.filter((beat) => beat.status === 'error').length;
    totalDuration += getShotDesignerTimeline(shot.shotDesigner).totalDuration;
  }
  return {
    shots: shotList.length,
    totalBeats,
    readyBeats,
    errorBeats,
    totalDuration: Math.round(totalDuration * 10) / 10,
    uninitializedShots,
    videoReadyShots,
  };
};

const visibleScenes = (scene: ShotDesignerScene, options: ShotDesignerCanvasBuildOptions) =>
  (options.showParkedScenes || !scene.parked) && (options.showEmptyScenes || scene.shots.length > 0);

export const buildShotDesignerCanvas = (options: ShotDesignerCanvasBuildOptions): ShotDesignerCanvasModel => {
  const nodes: ShotDesignerCanvasNode[] = [];
  const edges: ShotDesignerCanvasEdge[] = [];
  const positions = options.positions || {};
  const collapsedActs = new Set(options.collapsedActIds || []);
  const collapsedScenes = new Set(options.collapsedSceneIds || []);
  let actY = 0;

  const addNode = (node: Omit<ShotDesignerCanvasNode, 'position'> & { position?: { x: number; y: number } }) => {
    nodes.push({ ...node, position: positions[node.id] || node.position || { x: 0, y: 0 } });
  };
  const addShot = (shot: ShotPrompt, actId: string, sceneId: string, y: number) => {
    const shotId = `shot:${shot.shot}`;
    addNode({ id: shotId, kind: 'shot', entityId: String(shot.shot), shotNumber: shot.shot, actId, sceneId, position: { x: 460, y } });
    edges.push({ id: `edge:${sceneId}->${shotId}`, source: sceneId, target: shotId, kind: 'hierarchy' });
    const beats = shot.shotDesigner?.beats || [];
    let previousBeatId: string | undefined;
    beats.forEach((beat, index) => {
      const beatId = `beat:${shot.shot}:${beat.id}`;
      addNode({ id: beatId, kind: 'beat', entityId: beat.id, beatId: beat.id, shotNumber: shot.shot, actId, sceneId, position: { x: 780 + index * 270, y } });
      edges.push({
        id: previousBeatId ? `edge:${previousBeatId}->${beatId}` : `edge:${shotId}->${beatId}`,
        source: previousBeatId || shotId,
        target: beatId,
        kind: previousBeatId ? 'transition' : 'hierarchy',
        shotNumber: shot.shot,
        ...(previousBeatId ? { fromBeatId: previousBeatId } : {}),
      });
      previousBeatId = beat.id;
    });
  };

  for (const actEntry of options.hierarchy.acts) {
    const scenes = actEntry.scenes.filter((scene) => visibleScenes(scene, options));
    if (!options.showEmptyScenes && scenes.length === 0) continue;
    const actId = `act:${actEntry.act.id}`;
    addNode({ id: actId, kind: 'act', entityId: actEntry.act.id, position: { x: 0, y: actY } });
    if (collapsedActs.has(actEntry.act.id)) {
      actY += 160;
      continue;
    }
    let sceneY = actY + 130;
    for (const scene of scenes) {
      const sceneId = `scene:${scene.id}`;
      addNode({ id: sceneId, kind: 'scene', entityId: scene.id, actId: actEntry.act.id, position: { x: 210, y: sceneY } });
      edges.push({ id: `edge:${actId}->${sceneId}`, source: actId, target: sceneId, kind: 'hierarchy' });
      if (!collapsedScenes.has(scene.id)) scene.shots.forEach((shot, index) => addShot(shot, actEntry.act.id, sceneId, sceneY + 120 + index * 150));
      sceneY += 110 + (collapsedScenes.has(scene.id) ? 0 : Math.max(1, scene.shots.length) * 150);
    }
    actY = sceneY + 100;
  }

  if (options.hierarchy.unlinkedShots.length) {
    const actId = 'act:unlinked';
    const sceneId = 'scene:unlinked';
    addNode({ id: actId, kind: 'act', entityId: 'unlinked', position: { x: 0, y: actY } });
    addNode({ id: sceneId, kind: 'scene', entityId: 'unlinked', actId: 'unlinked', position: { x: 210, y: actY + 130 } });
    edges.push({ id: `edge:${actId}->${sceneId}`, source: actId, target: sceneId, kind: 'hierarchy' });
    options.hierarchy.unlinkedShots.forEach((shot, index) => addShot(shot, 'unlinked', sceneId, actY + 250 + index * 150));
  }

  return { nodes, edges };
};
