import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LONG_FORM_SETTINGS,
  buildLongFormPlan,
  normalizeLongFormSettings,
} from './longFormProduction.ts';
import { buildSceneWallFromProjectContext, normalizeSceneWallState } from '../data/sceneWallTypes.ts';
import type { ShotPrompt } from '../types.ts';

test('the default plan covers three hours with six production reels', () => {
  const plan = buildLongFormPlan();
  assert.deepEqual(plan.settings, DEFAULT_LONG_FORM_SETTINGS);
  assert.equal(plan.runtimeSeconds, 10800);
  assert.equal(plan.estimatedShots, 1080);
  assert.equal(plan.plannedGenerations, 3240);
  assert.equal(plan.generatedSeconds, 32400);
  assert.equal(plan.sequenceCount, 18);
  assert.equal(plan.reels.length, 6);
  assert.equal(plan.acts.length, 3);
  assert.deepEqual(plan.acts.map((act) => act.sceneRange), [
    { start: 1, end: 5 },
    { start: 6, end: 14 },
    { start: 15, end: 18 },
  ]);
  assert.deepEqual(plan.acts.map((act) => [act.shotStart, act.shotEnd]), [[1, 270], [271, 810], [811, 1080]]);
  assert.deepEqual(plan.reels[0], {
    index: 1,
    actNumber: 1,
    name: 'Reel 1',
    startMinute: 0,
    endMinute: 30,
    shotStart: 1,
    shotEnd: 180,
  });
  assert.deepEqual(plan.reels.at(-1), {
    index: 6,
    actNumber: 3,
    name: 'Reel 6',
    startMinute: 150,
    endMinute: 180,
    shotStart: 901,
    shotEnd: 1080,
  });
});

test('custom pacing produces contiguous shot and reel ranges', () => {
  const plan = buildLongFormPlan({
    targetRuntimeMinutes: 90,
    averageShotSeconds: 8,
    takesPerShot: 2,
    sequenceMinutes: 15,
    reelMinutes: 25,
  });
  assert.equal(plan.estimatedShots, 675);
  assert.equal(plan.plannedGenerations, 1350);
  assert.equal(plan.sequenceCount, 6);
  assert.equal(plan.reels.length, 4);
  assert.equal(plan.reels[0].shotStart, 1);
  assert.equal(plan.reels.at(-1)?.shotEnd, 675);
  assert.equal(plan.reels.at(-1)?.endMinute, 90);
  for (let index = 1; index < plan.reels.length; index += 1) {
    assert.equal(plan.reels[index].shotStart, plan.reels[index - 1].shotEnd + 1);
    assert.equal(plan.reels[index].startMinute, plan.reels[index - 1].endMinute);
  }
});

test('saved values are normalized to practical production limits', () => {
  assert.deepEqual(normalizeLongFormSettings({
    targetRuntimeMinutes: -10,
    averageShotSeconds: 0,
    takesPerShot: 99,
    sequenceMinutes: 1,
    reelMinutes: 1000,
    proofOfConceptMinutes: 0,
  }), {
    targetRuntimeMinutes: 30,
    averageShotSeconds: 4,
    takesPerShot: 10,
    sequenceMinutes: 5,
    reelMinutes: 60,
    proofOfConceptMinutes: 1,
  });
  assert.deepEqual(normalizeLongFormSettings({ targetRuntimeMinutes: Number.NaN }), DEFAULT_LONG_FORM_SETTINGS);
});

test('reel building follows screenplay scenes and preserves existing cards and links', () => {
  const scriptText = 'INT. FIRST LOCATION - DAY\n\nOpening.\n\nEXT. SECOND LOCATION - NIGHT\n\nConclusion.';
  const shotPrompts = Array.from({ length: 4 }, (_, index) => ({
    shot: index + 1,
    description: `Shot ${index + 1}`,
    prompt: `Shot ${index + 1}`,
  })) as ShotPrompt[];
  const initial = buildSceneWallFromProjectContext({
    scriptText,
    shotPrompts,
    totalScenes: 2,
    scenesPerReel: 1,
  });
  assert.equal(initial.scenes.length, 2);
  assert.equal(initial.reels.length, 2);
  assert.equal(initial.acts?.length, 3);
  assert.deepEqual(initial.scenes.map((scene) => scene.actId), ['act-1', 'act-2']);
  assert.deepEqual(initial.scenes.map((scene) => scene.slugline), ['INT. FIRST LOCATION - DAY', 'EXT. SECOND LOCATION - NIGHT']);
  assert.deepEqual(initial.scenes.map((scene) => scene.linkedShotNumbers), [[1, 2], [3, 4]]);

  initial.scenes[0].notes = 'Keep this production note';
  const rebuilt = buildSceneWallFromProjectContext({
    scriptText,
    shotPrompts,
    existing: { ...initial, reels: [] },
    totalScenes: 2,
    scenesPerReel: 1,
  });
  assert.equal(rebuilt.scenes[0].notes, 'Keep this production note');
  assert.deepEqual(rebuilt.scenes.map((scene) => scene.linkedShotNumbers), [[1, 2], [3, 4]]);
});


test('legacy Scene Wall projects migrate to acts without losing reels or shots', () => {
  const initial = buildSceneWallFromProjectContext({
    scriptText: 'INT. FIRST LOCATION - DAY\n\nOpening.\n\nEXT. SECOND LOCATION - NIGHT\n\nConclusion.',
    totalScenes: 2,
    scenesPerReel: 1,
  });
  const legacy = { ...initial, acts: undefined };
  legacy.scenes = legacy.scenes.map((scene) => ({ ...scene, actId: undefined }));
  const migrated = normalizeSceneWallState(legacy);
  assert.equal(migrated.acts?.length, 3);
  assert.deepEqual(migrated.scenes.map((scene) => scene.actId), ['act-1', 'act-2']);
  assert.deepEqual(migrated.scenes.map((scene) => scene.reelId), ['reel-1', 'reel-2']);
  assert.equal(migrated.scenes[0].shotCards.length, initial.scenes[0].shotCards.length);
});
