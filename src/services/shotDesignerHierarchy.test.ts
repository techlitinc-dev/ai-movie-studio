import test from 'node:test';
import assert from 'node:assert/strict';
import type { SceneWallState, ShotPrompt } from '../types.ts';
import { buildShotDesignerHierarchy, filterShotDesignerHierarchy } from './shotDesignerHierarchy.ts';

const shot = (shotNumber: number, sceneNumber?: number, actNumber?: number): ShotPrompt => ({
  shot: shotNumber,
  sceneNumber,
  actNumber,
  sceneSlugline: `INT. SCENE ${sceneNumber || 'UNLINKED'} - DAY`,
  prompt: `Shot ${shotNumber}`,
  description: `Shot ${shotNumber}`,
  characters: [],
  environment: null,
});

const wall: SceneWallState = {
  acts: [
    { id: 'act-a', index: 1, name: 'Act I', title: 'Setup', sceneRange: { start: 1, end: 1 } },
    { id: 'act-b', index: 2, name: 'Act II', title: 'Turn', sceneRange: { start: 2, end: 2 } },
  ],
  reels: [],
  scenes: [
    { id: 'scene-b', sceneNumber: 2, sceneCode: 'SC002', actId: 'act-b', order: 2, slugline: 'EXT. PIER - NIGHT', shotCards: [], linkedShotNumbers: [3], parked: false },
    { id: 'scene-a', sceneNumber: 1, sceneCode: 'SC001', actId: 'act-a', order: 1, slugline: 'INT. HOUSE - DAY', shotCards: [], linkedShotNumbers: [1, 2], parked: false },
    { id: 'scene-c', sceneNumber: 3, sceneCode: 'SC003', actId: 'act-b', order: 3, slugline: 'INT. PARKED - DAY', shotCards: [], parked: true },
  ],
};

test('Scene Wall links win, scenes are ordered, and unlinked shots stay reachable', () => {
  const result = buildShotDesignerHierarchy({ shotPrompts: [shot(3, 99), shot(1, 1), shot(2, 1), shot(4)], sceneWallState: wall });
  assert.deepEqual(result.acts.map((act) => act.act.id), ['act-a', 'act-b']);
  assert.deepEqual(result.acts[0].scenes[0].shots.map((entry) => entry.shot), [1, 2]);
  assert.deepEqual(result.acts[1].scenes[0].shots.map((entry) => entry.shot), [3]);
  assert.deepEqual(result.unlinkedShots.map((entry) => entry.shot), [4]);
  assert.equal(result.acts[1].scenes[1].parked, true);
});

test('shot metadata fallback creates acts and scenes without Scene Wall', () => {
  const result = buildShotDesignerHierarchy({ shotPrompts: [shot(2, 2, 2), shot(1, 1, 1)], sceneWallState: null });
  assert.equal(result.acts.length, 3);
  assert.deepEqual(result.acts[0].scenes[0].shots.map((entry) => entry.shot), [1]);
  assert.equal(result.acts[1].scenes[0].sceneNumber, 2);
  assert.deepEqual(result.acts[1].scenes[0].shots.map((entry) => entry.shot), [2]);
});

test('duplicate links are diagnosed and receive one canonical placement', () => {
  const duplicateWall: SceneWallState = {
    ...wall,
    scenes: wall.scenes.map((scene) => scene.id === 'scene-b' ? { ...scene, linkedShotNumbers: [1, 3] } : scene),
  };
  const result = buildShotDesignerHierarchy({ shotPrompts: [shot(1, 1), shot(3, 2)], sceneWallState: duplicateWall });
  assert.deepEqual(result.acts[0].scenes[0].shots.map((entry) => entry.shot), [1]);
  assert.deepEqual(result.acts[1].scenes[0].shots.map((entry) => entry.shot), [3]);
  assert.equal(result.diagnostics.filter((entry) => entry.includes('Shot 1')).length, 1);
});


test('act and scene filters preserve hierarchy while hiding unrelated shots', () => {
  const hierarchy = buildShotDesignerHierarchy({ shotPrompts: [shot(1, 1), shot(2, 1), shot(3, 2), shot(4)], sceneWallState: wall });
  const actOnly = filterShotDesignerHierarchy(hierarchy, { actId: 'act-b' });
  assert.deepEqual(actOnly.acts.map((act) => act.act.id), ['act-b']);
  assert.deepEqual(actOnly.acts[0].scenes[0].shots.map((entry) => entry.shot), [3]);
  assert.equal(actOnly.unlinkedShots.length, 0);
  const sceneOnly = filterShotDesignerHierarchy(hierarchy, { sceneNumber: 1 });
  assert.deepEqual(sceneOnly.acts[0].scenes[0].shots.map((entry) => entry.shot), [1, 2]);
  assert.equal(sceneOnly.acts.every((act) => act.scenes.every((scene) => scene.sceneNumber === 1)), true);
  assert.equal(sceneOnly.unlinkedShots.length, 0);
});
