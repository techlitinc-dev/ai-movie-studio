import test from 'node:test';
import assert from 'node:assert/strict';
import {
  actForScene,
  actNumberForScene,
  createMovieActs,
  formatActSceneShotLabel,
  reconcileMovieActs,
} from './movieHierarchy.ts';

test('movies use Act → Scene → Shot ranges with a three-act narrative structure', () => {
  const acts = createMovieActs(18, 180);
  assert.equal(acts.length, 3);
  assert.deepEqual(acts.map((act) => act.sceneRange), [
    { start: 1, end: 5 },
    { start: 6, end: 14 },
    { start: 15, end: 18 },
  ]);
  assert.deepEqual(acts.map((act) => [act.startMinute, act.endMinute]), [[0, 45], [45, 135], [135, 180]]);
  assert.equal(actForScene(acts, 6)?.name, 'Act 2');
  assert.equal(actNumberForScene(18, 18), 3);
  assert.equal(formatActSceneShotLabel(2, 8, 3), 'A2 · S8 · SH3');
  assert.equal(formatActSceneShotLabel(undefined, 8, 3), '8.3');
});

test('act reconciliation migrates existing scenes and preserves custom act names', () => {
  const acts = reconcileMovieActs([
    { id: 'opening', index: 1, name: 'Opening movement', title: 'Setup', sceneRange: { start: 1, end: 1 } },
  ], [
    { sceneNumber: 1, actId: 'opening' },
    { sceneNumber: 2 },
    { sceneNumber: 3 },
  ]);
  assert.equal(acts[0].name, 'Opening movement');
  assert.deepEqual(acts[0].sceneRange, { start: 1, end: 3 });
  assert.equal(actForScene(acts, 2)?.id, 'opening');
});
