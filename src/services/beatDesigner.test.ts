import test from 'node:test';
import assert from 'node:assert/strict';
import type { ReferenceItem, ShotPrompt, StoryBible } from '../types.ts';
import { createDefaultShotDesigner } from './shotDesigner.ts';
import {
  buildBeatDesignerPrompt,
  buildProjectLookContract,
  collectContinuityReferences,
  createDefaultBeatOptions,
  resolveBeatGenerationOptions,
} from './beatDesigner.ts';

const storyBible: StoryBible = {
  logline: 'A keeper races the tide.',
  characters: [{ name: 'Mara', description: 'Weathered keeper in her 40s' }],
  plotBeats: '',
  script: 'INT. LIGHTHOUSE KITCHEN - DAWN',
  productionGuidelines: 'Shoot on practical locations only; no modern plastic props.',
  selectedStyle: 'noir-bw',
  productionFormat: 'feature',
  creativeDNA: {
    directorMode: 'prestige',
    emotionalVector: 'restrained',
    pacingMode: 'slow_burn',
    characterEnergy: 'stoic',
    cameraBehavior: 'locked',
    editRhythm: 'invisible',
    lightingIntent: 'contrast',
  },
  worldbuilding: {
    universeName: 'The Outer Shoals',
    genre: 'Coastal noir',
    tone: 'Tense and mournful',
    era: '1950s',
    coreConflict: 'Man vs sea',
    magicSystem: 'None — strictly realistic',
    technologyLevel: 'Analogue 1950s radio and diesel engines only',
    rules: 'No digital screens or modern clothing.\nEvery interior is lit by practical tungsten or daylight.',
    history: '',
    mapLegend: '',
    factionsSummary: '',
    mapRegions: [],
    factions: [],
    environments: [{
      id: 'wenv-1', name: 'Lighthouse kitchen', containerType: 'settlement', biome: 'coastal',
      mood: 'salt-stained and cramped', purpose: 'Sanctuary', description: 'Whitewashed stone walls and a cast-iron stove.',
      hazards: '', resources: '', notes: 'Always cold blue dawn outside the window.',
    }],
    glossary: [],
    lookNotes: 'Desaturated silver highlights, deep blacks, 35mm grain.',
  },
  categorizedMoodboard: {
    categories: [
      { id: 'color_palette', label: 'Color Palette', icon: '', description: '' },
      { id: 'lighting', label: 'Lighting', icon: '', description: '' },
    ],
    items: [
      { id: 'mb-note', kind: 'text', categoryId: 'color_palette', text: '60% slate blue-grey, 30% bone white, 10% rust orange' },
      { id: 'mb-img', kind: 'image', categoryId: 'lighting', url: 'file:///mood/light.jpg', label: 'Hard window light' },
    ],
  },
  styleReferences: [{ id: 'sr-1', url: 'file:///style/ref.jpg', source: 'upload', label: 'Grain ref' }],
};

const references: ReferenceItem[] = [
  {
    id: 'char-mara', type: 'character', name: 'Mara', description: 'Weathered keeper, sharp cheekbones, grey-streaked bob',
    prompt: '', imageUrl: 'file:///refs/mara.png', characterSheetUrl: 'file:///refs/mara_sheet.png',
    consistencyLocks: ['grey-streaked bob', 'scar on left eyebrow'],
    doDontRules: 'Never glamour makeup; no smiling at the camera.',
    outfits: [{ id: 'out-oilskin', name: 'Yellow oilskin', prompt: 'worn mustard-yellow oilskin raincoat' }],
  },
  {
    id: 'env-kitchen', type: 'environment', name: 'Lighthouse kitchen', description: 'Stone kitchen with small window',
    prompt: '', imageUrl: 'file:///refs/kitchen.png',
  },
];

const shot: ShotPrompt = {
  shot: 4, actNumber: 1, sceneNumber: 2, sceneSlugline: 'INT. LIGHTHOUSE KITCHEN - DAWN',
  environment: 'Lighthouse kitchen', characters: ['Mara'],
  description: 'Mara pins a tide chart to the wall.', prompt: 'Mara pins a tide chart to the wall.',
  outfitSelections: { 'char-mara': 'out-oilskin' },
  startFrameUrl: 'file:///shots/shot4_start.png',
};

const designer = createDefaultShotDesigner(shot);
const beat = { ...designer.beats[1], prompt: 'Mara turns toward the crackling radio.' };

test('buildProjectLookContract collects world, format, DNA, moodboard and character rules', () => {
  const options = createDefaultBeatOptions(storyBible, designer);
  const contract = buildProjectLookContract({ storyBible, shot, references, designer, beat, options });
  assert.ok(contract.worldLines.some((l) => l.includes('1950s')));
  assert.equal(contract.worldRules.length, 2);
  assert.match(contract.formatLook, /anamorphic 2\.39:1/);
  assert.match(contract.visualStyle, /World art direction/);
  assert.match(contract.creativeDna, /slow burn/);
  assert.ok(contract.moodboardNotes.some((n) => n.text.includes('slate blue-grey')));
  assert.equal(contract.characterRules[0].outfitName, 'Yellow oilskin');
  assert.deepEqual(contract.characterRules[0].locks, ['grey-streaked bob', 'scar on left eyebrow']);
  assert.ok(contract.sceneRules.some((r) => r.includes('Whitewashed stone walls')));
});

test('collectContinuityReferences binds one job per image and respects toggles', () => {
  const options = createDefaultBeatOptions(storyBible, designer);
  const refs = collectContinuityReferences({ storyBible, shot, references, designer, beat, options });
  const roles = refs.map((r) => r.role);
  assert.ok(roles.includes('previous-beat'));
  assert.ok(roles.includes('character'));
  assert.ok(roles.includes('environment'));
  assert.ok(roles.includes('moodboard'));
  assert.ok(roles.includes('style'));
  assert.equal(refs.find((r) => r.role === 'character')?.url, 'file:///refs/mara_sheet.png');

  const noMood = collectContinuityReferences({
    storyBible, shot, references, designer, beat,
    options: { ...options, anchors: { ...options.anchors, moodboard: false, styleReferences: false } },
  });
  assert.ok(!noMood.some((r) => r.role === 'moodboard' || r.role === 'style'));
});

test('buildBeatDesignerPrompt requires a distinct beat action while enforcing continuity rules', () => {
  const options = createDefaultBeatOptions(storyBible, designer);
  const { prompt, sections } = buildBeatDesignerPrompt({ storyBible, shot, references, designer, beat, options });
  assert.match(prompt, /NEW BEAT ACTION:/);
  assert.match(prompt, /PRESERVE FROM REFERENCES:/);
  assert.match(prompt, /Do not duplicate their pose, blocking or composition/);
  assert.doesNotMatch(prompt, /100% identical otherwise/);
  assert.match(prompt, /Image 1/);
  assert.match(prompt, /World rule: No digital screens/);
  assert.match(prompt, /slate blue-grey/);
  assert.match(prompt, /grey-streaked bob/);
  assert.match(prompt, /mustard-yellow oilskin/);
  assert.match(prompt, /anamorphic 2\.39:1/);
  assert.ok(sections.filter((s) => s.active).length >= 5);
});

test('buildBeatDesignerPrompt falls back to full text-to-image prompt without references and honors customPrompt', () => {
  const options = {
    ...createDefaultBeatOptions(storyBible, designer),
    anchors: { previousBeat: false, shotStartFrame: false, characters: false, environment: false, props: false, moodboard: false, styleReferences: false },
    lightingPresetId: 'golden',
  };
  const presets = { lightingPrompt: 'golden hour lighting, warm sunlight, sunset glow' };
  const bareShot = { ...shot, startFrameUrl: undefined, contextReferences: undefined };
  const { prompt } = buildBeatDesignerPrompt({ storyBible, shot: bareShot, references: [], designer: { ...designer, beats: [{ ...beat, imageUrl: undefined }] }, beat: { ...beat, imageUrl: undefined }, options, presets });
  assert.match(prompt, /Cinematic film still/);
  assert.match(prompt, /golden hour lighting/);

  const custom = buildBeatDesignerPrompt({ storyBible, shot, references, designer, beat, options: { ...options, customPrompt: 'Custom keyframe prompt.' } });
  assert.equal(custom.prompt, 'Custom keyframe prompt.');
});


test('resolveBeatGenerationOptions reuses saved quick-generation settings with one take', () => {
  const defaults = createDefaultBeatOptions(storyBible, designer);
  const savedBeat = {
    ...beat,
    generationOptions: {
      ...defaults,
      modelId: 'gpt-image-2',
      seed: 42,
      customPrompt: 'Saved custom prompt',
      takeCount: 4,
      anchors: { ...defaults.anchors, moodboard: false },
    },
  };
  const resolved = resolveBeatGenerationOptions(storyBible, designer, savedBeat);
  assert.equal(resolved.modelId, 'gpt-image-2');
  assert.equal(resolved.seed, 42);
  assert.equal(resolved.customPrompt, 'Saved custom prompt');
  assert.equal(resolved.takeCount, 1);
  assert.equal(resolved.anchors.moodboard, false);
});
