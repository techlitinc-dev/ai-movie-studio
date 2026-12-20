import test from 'node:test';
import assert from 'node:assert/strict';
import type { ShotPrompt } from '../types.ts';
import { createDefaultShotDesigner } from './shotDesigner.ts';
import { buildShotDesignerHierarchy } from './shotDesignerHierarchy.ts';
import {
  buildShotDesignerCanvas,
  getShotDesignerStats,
  normalizeShotDesignerCanvas,
  reconcileCanvasPositions,
} from './shotDesignerCanvas.ts';

const makeShot = (shotNumber: number, sceneNumber: number, initialized = true): ShotPrompt => {
  const shot: ShotPrompt = { shot: shotNumber, sceneNumber, actNumber: 1, sceneSlugline: `SCENE ${sceneNumber}`, prompt: '', description: `Shot ${shotNumber}`, characters: [], environment: null };
  return initialized ? { ...shot, shotDesigner: createDefaultShotDesigner(shot) } : shot;
};

const hierarchy = buildShotDesignerHierarchy({ shotPrompts: [makeShot(1, 1), makeShot(2, 1, false), makeShot(3, 2)], sceneWallState: null });

test('stats count designed beats, readiness, duration, and video state', () => {
  const shots = [makeShot(1, 1), makeShot(2, 1, false)];
  shots[0].videoUrl = 'file:///shot.mp4';
  const stats = getShotDesignerStats(shots);
  assert.equal(stats.totalBeats, 3);
  assert.equal(stats.readyBeats, 0);
  assert.equal(stats.uninitializedShots, 1);
  assert.equal(stats.videoReadyShots, 1);
  assert.equal(stats.totalDuration, 9);
});

test('canvas includes beat nodes, hides empty scenes, and derives transitions', () => {
  const graph = buildShotDesignerCanvas({ hierarchy, showEmptyScenes: false, showParkedScenes: false });
  assert.equal(graph.nodes.filter((node) => node.kind === 'beat').length, 6);
  assert.equal(graph.nodes.filter((node) => node.kind === 'shot').length, 3);
  assert.equal(graph.edges.some((edge) => edge.kind === 'transition'), true);
  assert.equal(graph.nodes.some((node) => node.kind === 'scene' && node.entityId === 'scene-number:2'), true);
});

test('collapsed groups and saved positions survive graph rebuilding', () => {
  const actId = hierarchy.acts[0].act.id;
  const graph = buildShotDesignerCanvas({
    hierarchy,
    collapsedActIds: [actId],
    collapsedSceneIds: [],
    showEmptyScenes: true,
    showParkedScenes: true,
    positions: { [`act:${actId}`]: { x: 99, y: 77 } },
  });
  assert.equal(graph.nodes.filter((node) => node.kind === 'beat').length, 0);
  assert.deepEqual(graph.nodes.find((node) => node.id === `act:${actId}`)?.position, { x: 99, y: 77 });
});

test('canvas normalization clamps viewport and position reconciliation prunes stale ids', () => {
  const state = normalizeShotDesignerCanvas({ version: 1, positions: { 'shot:1': { x: 10, y: 20 } }, viewport: { x: 1, y: 2, zoom: 999 }, collapsedActIds: [], collapsedSceneIds: [] });
  assert.equal(state.viewport?.zoom, 4);
  const positions = reconcileCanvasPositions(state.positions, new Set(['shot:1']));
  assert.deepEqual(positions, { 'shot:1': { x: 10, y: 20 } });
  assert.deepEqual(reconcileCanvasPositions(positions, new Set()), {});
});


test('dense graph builds 500 beat nodes with stable ids and stats', () => {
  const shots = Array.from({ length: 100 }, (_, index) => {
    const shot = makeShot(index + 1, (index % 10) + 1);
    let designer = createDefaultShotDesigner(shot);
    designer = { ...designer, beats: [...designer.beats, ...designer.beats.slice(0, 2).map((beat, copy) => ({ ...beat, id: `${beat.id}-copy-${copy}` }))] };
    return { ...shot, shotDesigner: designer };
  });
  const denseHierarchy = buildShotDesignerHierarchy({ shotPrompts: shots, sceneWallState: null });
  const started = Date.now();
  const graph = buildShotDesignerCanvas({ hierarchy: denseHierarchy, showEmptyScenes: false, showParkedScenes: false });
  assert.equal(graph.nodes.filter((node) => node.kind === 'beat').length, 500);
  assert.equal(new Set(graph.nodes.map((node) => node.id)).size, graph.nodes.length);
  assert.equal(getShotDesignerStats(shots).totalBeats, 500);
  assert.ok(Date.now() - started < 5000);
});

test('getShotDesignerStats tolerates dialogue-only partial shotDesigner entries', () => {
  const partialShot: ShotPrompt = {
    ...makeShot(4, 1, false),
    shotDesigner: { dialogue: [{ id: 'd1', character: 'Mara', text: 'Hi.', startSeconds: 0, durationSeconds: 1 }] } as unknown as ShotPrompt['shotDesigner'],
  };
  const stats = getShotDesignerStats([partialShot, makeShot(5, 1)]);
  assert.equal(stats.shots, 2);
  assert.equal(stats.totalBeats, 3);
  assert.equal(stats.uninitializedShots, 1);
});
