import test from 'node:test';
import assert from 'node:assert/strict';
import type { ShotPrompt } from '../types.ts';
import { isStructuredShotPrompt } from '../utils/shotVideoPrompt.ts';
import {
  addBeatAfter,
  buildBeatImagePrompt,
  buildGuidedShotPrompt,
  buildInBetweenPrompt,
  buildInBetweenStillPrompt,
  buildKlingMultiPrompt,
  buildTimelineRenderPlan,
  clampBeatDuration,
  createDefaultShotDesigner,
  getShotDesignerTimeline,
  hasShotDesignerBeats,
  moveBeat,
  normalizeShotDesigner,
  removeBeat,
  reorderBeat,
  duplicateBeatAfter,
  insertBeatAfter,
  moveBeatBetweenDesigners,
  setInBetween,
  updateBeat,
} from './shotDesigner.ts';

const makeShot = (overrides: Partial<ShotPrompt> = {}): ShotPrompt => ({
  shot: 7,
  actNumber: 1,
  sceneNumber: 3,
  sceneSlugline: 'INT. LIGHTHOUSE KITCHEN - DAWN',
  environment: 'Lighthouse kitchen',
  characters: ['Mara'],
  prompt: 'Mara pins a tide chart to the wall.',
  description: 'Mara unrolls a tide chart across the table.',
  startFrameUrl: 'file:///project/media/images/start.png',
  endFrameUrl: 'file:///project/media/images/end.png',
  ...overrides,
});

test('clampBeatDuration keeps durations within 0.5s and 30s', () => {
  assert.equal(clampBeatDuration(0), 3);
  assert.equal(clampBeatDuration(-2), 3);
  assert.equal(clampBeatDuration(0.1), 0.5);
  assert.equal(clampBeatDuration(4.25), 4.3);
  assert.equal(clampBeatDuration(99), 30);
});

test('createDefaultShotDesigner seeds opening/turn/resolve beats from the shot frames', () => {
  const designer = createDefaultShotDesigner(makeShot());
  assert.equal(designer.beats.length, 3);
  assert.equal(designer.beats[0].imageUrl, 'file:///project/media/images/start.png');
  assert.equal(designer.beats[2].imageUrl, 'file:///project/media/images/end.png');
  assert.equal(designer.inBetweens.length, 2);
  assert.equal(designer.inBetweens[0].mode, 'video');
});

test('getShotDesignerTimeline accumulates beat durations and attaches in-betweens', () => {
  let designer = createDefaultShotDesigner(makeShot());
  designer = updateBeat(designer, designer.beats[0].id, { durationSeconds: 2 });
  designer = updateBeat(designer, designer.beats[1].id, { durationSeconds: 4.5 });
  designer = updateBeat(designer, designer.beats[2].id, { durationSeconds: 1.5 });
  const { segments, totalDuration } = getShotDesignerTimeline(designer);
  assert.equal(totalDuration, 8);
  assert.deepEqual(segments.map((s) => [s.start, s.end]), [[0, 2], [2, 6.5], [6.5, 8]]);
  assert.equal(segments[0].inBetween?.fromBeatId, designer.beats[0].id);
  assert.equal(segments[2].inBetween, null);
});

test('addBeatAfter, moveBeat and removeBeat keep in-betweens reconciled', () => {
  const base = createDefaultShotDesigner(makeShot());
  const [b1, b2, b3] = base.beats.map((b) => b.id);
  const added = addBeatAfter(base, b1);
  assert.equal(added.beats.length, 4);
  assert.match(added.beats[1].title, /^Beat 2/);
  assert.match(added.beats[3].title, /^Beat 4/);

  const moved = moveBeat(base, b3, -1);
  assert.deepEqual(moved.beats.map((b) => b.id), [b1, b3, b2]);

  const removed = removeBeat(base, b2);
  assert.equal(removed.beats.length, 2);
  assert.equal(removed.inBetweens.length, 1);
  assert.equal(removed.inBetweens[0].fromBeatId, b1);
  assert.equal(removeBeat(removed, b1).beats.length, 1);
});

test('normalizeShotDesigner drops orphan in-betweens and clamps values', () => {
  const shot = makeShot();
  const base = createDefaultShotDesigner(shot);
  const normalized = normalizeShotDesigner({
    ...base,
    beats: [{ ...base.beats[0], durationSeconds: 500 }, { ...base.beats[1] }],
    inBetweens: [
      { fromBeatId: base.beats[0].id, mode: 'image', frameCount: 99 },
      { fromBeatId: 'ghost-beat', mode: 'video' },
    ],
  }, shot);
  assert.equal(normalized.beats[0].durationSeconds, 30);
  assert.equal(normalized.inBetweens.length, 1);
  assert.equal(normalized.inBetweens[0].mode, 'image');
  assert.equal(normalized.inBetweens[0].frameCount, 4);
});

test('normalizeShotDesigner seeds fallback beats for dialogue-only state without losing dialogue', () => {
  const shot = makeShot();
  const partial = {
    dialogue: [{ id: 'line-1', character: 'Mara', text: 'Keep the seal intact.', startSeconds: 0.5, durationSeconds: 2.5 }],
  };
  assert.equal(hasShotDesignerBeats(partial as never), false);
  const normalized = normalizeShotDesigner(partial, shot);
  assert.equal(hasShotDesignerBeats(normalized), true);
  assert.equal(normalized.beats.length, 3);
  assert.equal(normalized.inBetweens.length, 2);
  assert.equal(normalized.dialogue.length, 1);
  assert.equal(normalized.dialogue[0].text, 'Keep the seal intact.');
  assert.equal(normalized.dialogue[0].durationSeconds, 2.5);

  const timeline = getShotDesignerTimeline(partial as never);
  assert.deepEqual(timeline, { segments: [], totalDuration: 0 });
});

test('buildBeatImagePrompt uses LIRA surgical preservation when a previous keyframe exists', () => {
  const shot = makeShot();
  const designer = createDefaultShotDesigner(shot);
  const first = buildBeatImagePrompt({ shot, beat: designer.beats[0], referenceNames: ['Mara'] });
  assert.match(first, /Mara/);
  assert.match(first, /INT\. LIGHTHOUSE KITCHEN/);

  const second = buildBeatImagePrompt({ shot, beat: designer.beats[1], previousBeat: designer.beats[0] });
  assert.match(second, /PRESERVE EXACTLY/);
  assert.match(second, /facial features/);
});

test('in-between prompts describe continuous motion and percentage interpolation', () => {
  const shot = makeShot();
  const designer = createDefaultShotDesigner(shot);
  const videoPrompt = buildInBetweenPrompt({ shot, fromBeat: designer.beats[0], toBeat: designer.beats[1] });
  assert.match(videoPrompt, /unbroken take/i);
  assert.match(videoPrompt, /Opening|tide chart/i);

  const stillPrompt = buildInBetweenStillPrompt({ fromBeat: designer.beats[0], toBeat: designer.beats[1], stepIndex: 0, stepCount: 1 });
  assert.match(stillPrompt, /50% of the way/);
});

test('buildGuidedShotPrompt produces a structured prompt that bypasses reshaping', () => {
  const shot = makeShot();
  let designer = createDefaultShotDesigner(shot);
  designer = {
    ...designer,
    dialogue: [{ id: 'd1', character: 'Mara', text: 'Three hours before the water turns.', startSeconds: 1, durationSeconds: 2.5 }],
    music: { url: 'file:///project/media/audio/score.mp3', startSeconds: 0, volume: 0.5, enabled: true },
  };
  const prompt = buildGuidedShotPrompt({ shot, designer });
  assert.equal(isStructuredShotPrompt(prompt), true);
  assert.match(prompt, /\[0\.0s–3\.0s\] Beat 1/);
  assert.match(prompt, /Three hours before the water turns/);
  assert.match(prompt, /ducking under dialogue/);
  assert.equal(buildKlingMultiPrompt(designer).length, 3);
});

test('buildTimelineRenderPlan orders video clips, splits image in-betweens and mixes audio', () => {
  const shot = makeShot();
  let designer = createDefaultShotDesigner(shot);
  const [b1, b2] = designer.beats;
  designer = updateBeat(designer, b1.id, { imageUrl: 'file:///b1.png', durationSeconds: 4 });
  designer = updateBeat(designer, b2.id, { imageUrl: 'file:///b2.png', durationSeconds: 2 });
  designer = setInBetween(designer, b1.id, { mode: 'image', frameCount: 1, frameUrls: ['file:///mid.png'] });
  designer = setInBetween(designer, b2.id, { mode: 'video', videoUrl: 'file:///seg2.mp4' });
  designer = {
    ...designer,
    music: { mediaId: 'm1', url: 'file:///music.mp3', startSeconds: 1, volume: 0.4, enabled: true },
    dialogue: [{ id: 'd1', character: 'Mara', text: 'Go.', startSeconds: 0.5, durationSeconds: 1, audioUrl: 'file:///voice.wav' }],
  };
  const plan = buildTimelineRenderPlan({ designer });
  assert.equal(plan.missing.length, 0);
  assert.equal(plan.totalDuration, 9);
  assert.deepEqual(plan.videoClips.map((c) => [c.imageUrl || c.url, c.start, c.duration]), [
    ['file:///b1.png', 0, 2],
    ['file:///mid.png', 2, 2],
    ['file:///seg2.mp4', 4, 2],
    ['file:///project/media/images/end.png', 6, 3],
  ]);
  assert.deepEqual(plan.audioClips.map((c) => [c.kind, c.start, c.duration, c.volume]), [
    ['music', 1, 8, 0.4],
    ['dialogue', 0.5, 1, 1],
  ]);
});


test('reorderBeat moves a beat to an exact sibling index and reconciles transitions', () => {
  const base = createDefaultShotDesigner(makeShot());
  const [b1, b2, b3] = base.beats.map((beat) => beat.id);
  const moved = reorderBeat(base, b3, 0);
  assert.deepEqual(moved.beats.map((beat) => beat.id), [b3, b1, b2]);
  assert.deepEqual(moved.inBetweens.map((entry) => entry.fromBeatId), [b3, b1]);
});

test('duplicateBeatAfter clones content with a new id and insertBeatAfter preserves the supplied beat', () => {
  const base = createDefaultShotDesigner(makeShot());
  const duplicated = duplicateBeatAfter(base, base.beats[0].id);
  assert.equal(duplicated.beats.length, 4);
  assert.notEqual(duplicated.beats[1].id, base.beats[0].id);
  assert.equal(duplicated.beats[1].prompt, base.beats[0].prompt);
  const custom = { ...base.beats[2], id: 'custom-beat', title: 'Custom' };
  const inserted = insertBeatAfter(base, custom, base.beats[0].id);
  assert.equal(inserted.beats[1].id, 'custom-beat');
});

test('moveBeatBetweenDesigners removes the source beat and inserts it into the target', () => {
  const source = createDefaultShotDesigner(makeShot());
  const target = createDefaultShotDesigner(makeShot({ shot: 8, startFrameUrl: undefined, endFrameUrl: undefined }));
  const movedId = source.beats[1].id;
  const result = moveBeatBetweenDesigners(source, target, movedId, target.beats[0].id);
  assert.equal(result.source.beats.some((beat) => beat.id === movedId), false);
  assert.equal(result.target.beats[1].id, movedId);
  assert.equal(result.source.inBetweens.some((entry) => entry.fromBeatId === movedId), false);
});
