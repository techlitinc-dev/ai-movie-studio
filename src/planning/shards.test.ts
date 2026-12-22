import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPlanTransaction, initMoviePlan } from './store';
import { isValidMoviePlanPayload } from './planStorage';
import {
  changedSequenceIds,
  computePlanShardHash,
  isShardedPlanManifest,
  mergePlanShards,
  splitPlanToShards,
} from './shards';
import type { Beat, MoviePlan, SceneCard, ShotPlanEntry } from './types';

const makePlan = (): MoviePlan => {
  const base = initMoviePlan({} as never, {
    planId: 'plan-test',
    nowIso: new Date().toISOString(),
    references: [],
  });
  return applyPlanTransaction(
    base,
    (draft) => {
      draft.sequences.push(
        { id: 'seq-1', order: 1, label: 'Dusk', kind: 'sequence', objective: 'o', opposition: 'p' },
        { id: 'seq-2', order: 2, label: 'Night', kind: 'sequence', objective: 'o', opposition: 'p' },
      );
      const beat = (id: string, sequenceId: string, title: string): Beat => ({
        id, sequenceId, orderKey: id, title, changeKind: 'information',
        summary: `${title} summary.`, fromState: 'a', toState: 'b',
        stimulus: 's', intention: 'i', action: 'act', reaction: 'r',
        motive: 'm', obstacle: 'o', stakes: 'st', subtext: 'sub', intensityCeiling: 0.5,
        targetSeconds: 20,
      } as Beat);
      draft.beats.push(
        beat('beat-seq-1-1', 'seq-1', 'B1'), beat('beat-seq-1-2', 'seq-1', 'B2'),
        beat('beat-seq-2-1', 'seq-2', 'B3'),
      );
      const scene = (id: string, sequenceId: string, slugline: string): SceneCard => ({
        id, sequenceId, orderKey: id, slugline, locationName: 'L', storyDay: 1,
        sceneOwnerRefId: '', presentCharacterIds: [], characterObjectiveById: {},
        valueAtStake: 'v', entryCharge: 'neutral', exitCharge: '-', sceneGoal: 'g',
        obstacle: 'o', surfaceTopic: 't', realTopic: 'r', dialogueSceneType: 'confession',
        blocks: [], dialogueLines: [],
      } as unknown as SceneCard);
      draft.scenes.push(
        scene('scene-seq-1-1', 'seq-1', 'INT. A - DAY'),
        scene('scene-seq-1-2', 'seq-1', 'INT. B - NIGHT'),
        scene('scene-seq-2-1', 'seq-2', 'EXT. C - DUSK'),
      );
      const shot = (id: string, sceneId: string): ShotPlanEntry => ({
        id, shotPromptId: id, sceneId, orderInScene: 0, targetDurationSec: 6,
        contract: {} as never, dialogueRole: 'none', spokenLines: [],
        soundSlice: {
          roomTonePrompt: 'tone', foleyNotes: '', hardSfxNotes: '',
          voicePerspective: 'natural-room', musicFunction: 'none',
        },
        builtAgainst: {},
      } as unknown as ShotPlanEntry);
      draft.shots.push(
        shot('sh-1', 'scene-seq-1-1'), shot('sh-2', 'scene-seq-1-2'), shot('sh-3', 'scene-seq-2-1'),
      );
    },
    { actor: 'test', nowIso: new Date().toISOString(), nodeIdsTouched: ['sequences'] },
  );
};

test('split produces a valid manifest and merge round-trips the plan', () => {
  const plan = makePlan();
  const { manifest, shards } = splitPlanToShards(plan);
  assert.equal(shards.length, 2);
  assert.ok(isValidMoviePlanPayload(manifest), 'manifest stays a valid MoviePlan payload');
  assert.ok(isShardedPlanManifest(manifest));
  assert.equal(manifest.beats.length, 0);

  const merged = mergePlanShards(manifest, shards.map((s) => ({ file: s.file, data: s.data })));
  assert.equal(merged.issues.length, 0);
  assert.equal(merged.plan.beats.length, 3);
  assert.equal(merged.plan.scenes.length, 3);
  assert.equal(merged.plan.shots.length, 3);
  assert.equal(merged.plan.sequences[1].id, 'seq-2');
  assert.equal(merged.plan.shots[2].sceneId, 'scene-seq-2-1');
});

test('merge flags tampered shards by hash', () => {
  const plan = makePlan();
  const { manifest, shards } = splitPlanToShards(plan);
  const tampered = shards.map((s) =>
    s.sequenceId === 'seq-1'
      ? { file: s.file, data: { ...s.data, beats: [] } }
      : { file: s.file, data: s.data });
  const merged = mergePlanShards(manifest, tampered);
  assert.ok(merged.issues.some((i) => i.file.includes('seq-1')));
});

test('changedSequenceIds diffs plan content per sequence', () => {
  const plan = makePlan();
  assert.deepEqual(changedSequenceIds(plan, plan), []);
  assert.deepEqual(changedSequenceIds(undefined, plan), ['seq-1', 'seq-2']);
  const modified = applyPlanTransaction(
    plan,
    (draft) => {
      draft.beats.find((b) => b.id === 'beat-seq-2-1')!.title = 'Renamed';
    },
    { actor: 'test', nowIso: new Date().toISOString(), nodeIdsTouched: ['beats'] },
  );
  assert.deepEqual(changedSequenceIds(plan, modified), ['seq-2']);
  assert.notEqual(computePlanShardHash(plan, 'seq-2'), computePlanShardHash(modified, 'seq-2'));
  assert.equal(computePlanShardHash(plan, 'seq-1'), computePlanShardHash(modified, 'seq-1'));
});
