import test from 'node:test';
import assert from 'node:assert/strict';
import type { ShotDesignerState } from '../types.ts';
import { hydrateShotDesignerFromProject, serializeShotDesignerForProject } from './shotDesignerPersistence.ts';

const designer: ShotDesignerState = {
  beats: [{ id: 'b1', title: 'Beat 1', prompt: 'Opening', durationSeconds: 3, imageUrl: 'file:///old/beat.png', imageMediaId: 'media-b1', status: 'generating' }],
  inBetweens: [],
  dialogue: [{ id: 'd1', character: 'Mara', text: 'Go.', startSeconds: 0, durationSeconds: 2, audioUrl: 'https://cdn/voice.mp3', audioMediaId: 'media-voice' }],
  music: { mediaId: 'media-music', url: 'file:///old/music.mp3', startSeconds: 0, volume: 0.5, enabled: true },
  aspectRatio: '16:9', imageModelId: 'nano', videoModelId: 'kling',
};

test('nested media uses Library paths and transient generation state is reset', async () => {
  const serialized = await serializeShotDesignerForProject(designer, async ({ mediaId, fallbackPath }) => mediaId ? `media/${mediaId}.bin` : fallbackPath);
  assert.equal(serialized.beats[0].imagePath, 'media/media-b1.bin');
  assert.equal(serialized.beats[0].imageUrl, undefined);
  assert.equal(serialized.beats[0].status, 'idle');
  assert.equal(serialized.dialogue[0].audioPath, 'media/media-voice.bin');
  assert.equal(serialized.music?.audioPath, 'media/media-music.bin');
  const hydrated = hydrateShotDesignerFromProject(serialized, (path) => `file:///new/${path}`);
  assert.equal(hydrated.beats[0].imageUrl, 'file:///new/media/media-b1.bin');
  assert.equal(hydrated.dialogue[0].audioUrl, 'file:///new/media/media-voice.bin');
  assert.equal(hydrated.music?.url, 'file:///new/media/media-music.bin');
});

test('in-between frames and video receive independent paths', async () => {
  const input: ShotDesignerState = {
    ...designer,
    beats: [
      { ...designer.beats[0], status: 'ready' },
      { id: 'b2', title: 'Beat 2', prompt: 'Resolve', durationSeconds: 3 },
    ],
    inBetweens: [{ fromBeatId: 'b1', mode: 'image', frameUrls: ['file:///old/mid.png'], videoUrl: 'file:///old/ib.mp4', status: 'generating' }],
  };
  const serialized = await serializeShotDesignerForProject(input, async ({ fallbackPath }) => fallbackPath);
  assert.deepEqual(serialized.inBetweens[0].framePaths, ['media/shot-designer/ib-0.png']);
  assert.equal(serialized.inBetweens[0].videoPath, 'media/shot-designer/ib-video.mp4');
  assert.equal(serialized.inBetweens[0].status, 'idle');
  const hydrated = hydrateShotDesignerFromProject(serialized, (path) => `file:///new/${path}`);
  assert.deepEqual(hydrated.inBetweens[0].frameUrls, ['file:///new/media/shot-designer/ib-0.png']);
  assert.equal(hydrated.inBetweens[0].videoUrl, 'file:///new/media/shot-designer/ib-video.mp4');
});

test('serialize and hydrate tolerate partial shotDesigner missing beats or inBetweens', async () => {
  const partial = { dialogue: designer.dialogue } as unknown as ShotDesignerState;
  const serialized = await serializeShotDesignerForProject(partial, async () => undefined);
  assert.deepEqual(serialized.beats, []);
  assert.deepEqual(serialized.inBetweens, []);
  assert.equal(serialized.dialogue.length, 1);

  const hydrated = hydrateShotDesignerFromProject({ dialogue: partial.dialogue } as never, (path) => path);
  assert.deepEqual(hydrated.beats, []);
  assert.deepEqual(hydrated.inBetweens, []);
  assert.equal(hydrated.dialogue.length, 1);
});
