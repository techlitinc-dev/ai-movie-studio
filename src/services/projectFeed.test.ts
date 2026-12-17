import test from 'node:test';
import assert from 'node:assert/strict';
import type { MediaItem, ReferenceItem, ShotPrompt, StoryBible } from '../types.ts';
import { collectProjectFeedImages } from './projectFeed.ts';

const bible = (patch: Partial<StoryBible> = {}): StoryBible => ({
  logline: '',
  characters: [],
  plotBeats: '',
  script: '',
  productionGuidelines: '',
  ...patch,
});

const shot = (patch: Partial<ShotPrompt> = {}): ShotPrompt => ({
  shot: 1,
  prompt: 'A wide cinematic frame',
  description: 'Opening frame',
  characters: [],
  environment: null,
  ...patch,
});

const reference = (patch: Partial<ReferenceItem> = {}): ReferenceItem => ({
  id: 'character-1',
  type: 'character',
  name: 'Cal',
  description: 'Main character',
  prompt: 'Portrait of Cal',
  imageUrl: null,
  isGenerating: false,
  ...patch,
});

const media = (patch: Partial<MediaItem> = {}): MediaItem => ({
  id: 'media-1',
  name: 'Generated frame',
  type: 'image',
  url: 'image://library',
  source: 'generated',
  ...patch,
});

test('project feed includes shot versions and unique images across sources', () => {
  const images = collectProjectFeedImages({
    storyBible: bible(),
    shotPrompts: [shot({ imageUrl: 'image://frame-b', imageVersions: ['image://frame-a', 'image://frame-b'], startFrameUrl: 'image://start' })],
    references: [reference({ imageUrl: 'image://ref-a', imageVersions: ['image://ref-a', 'image://ref-b'] })],
    mediaItems: [media({ url: 'image://frame-b' }), media({ id: 'media-2', url: 'image://library' })],
  });

  assert.deepEqual(images.map((image) => image.url), [
    'image://frame-b',
    'image://frame-a',
    'image://start',
    'image://ref-a',
    'image://ref-b',
    'image://library',
  ]);
  assert.equal(images[0].shotNumber, 1);
  assert.equal(images[1].detail, 'Storyboard · Version 1');
});

test('project feed collects nested concepts, moodboards, scene stills and marketing art', () => {
  const images = collectProjectFeedImages({
    storyBible: bible({
      title: 'Cully Hill Boys',
      posterUrl: 'image://poster',
      categorizedMoodboard: {
        categories: [{ id: 'lighting', label: 'Lighting', icon: '', description: '', color: '' }],
        items: [{ id: 'mood-1', kind: 'image', categoryId: 'lighting', url: 'image://mood', label: 'Night lighting' }],
      },
      moodboard: [{ id: 'legacy-1', url: 'image://mood' }],
      styleReferences: [{ id: 'style-1', url: 'image://style', source: 'upload' }],
      extraAssets: {
        assets: [{ id: 'social-1', category: 'social_media', name: 'Launch card', imageUrl: 'image://social', imageVersions: ['image://social-alt'], createdAt: '2026-01-01T00:00:00Z' }],
      },
    }),
    references: [reference({
      imageUrl: 'image://cal',
      outfits: [{ id: 'outfit-1', name: 'Night outfit', prompt: 'Black coat', imageUrl: 'image://outfit', multiAngleUrls: ['image://outfit-back'] }],
      ageVariants: [{ id: 'age-1', label: 'Young Cal', age: 18, imageUrl: 'image://young-cal' }],
    })],
    sceneWall: {
      reels: [],
      scenes: [{ id: 'scene-1', sceneNumber: 1, sceneCode: 'SC001', order: 1, slugline: 'EXT. PIER - NIGHT', imageUrl: 'image://scene', shotCards: [{ id: 'card-1', code: 'SC001_01', title: 'Pier wide', imageUrl: 'image://scene-shot' }] }],
    },
  });

  assert.deepEqual(new Set(images.map((image) => image.source)), new Set(['concept', 'moodboard', 'scene', 'marketing']));
  assert.equal(images.filter((image) => image.url === 'image://mood').length, 1);
  assert.equal(images.find((image) => image.url === 'image://outfit-back')?.detail, 'Character · Outfit angle 1');
  assert.equal(images.find((image) => image.url === 'image://young-cal')?.name, 'Cal · Young Cal');
  assert.equal(images.find((image) => image.url === 'image://scene-shot')?.detail, 'SC001 · Shot card');
  assert.equal(images.find((image) => image.url === 'image://social-alt')?.detail, 'Marketing · Version 1');
});
