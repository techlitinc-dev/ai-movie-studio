import test from 'node:test';
import assert from 'node:assert/strict';
import type { ReferenceItem, StoryBible } from '../types';
import type { MoviePlan } from '../planning/types';
import { initMoviePlan } from '../planning/store';
import { projectMoviePlanToLegacy } from '../planning/projectLegacy';
import {
  deriveSceneEnvironmentInfo,
  projectReferencesFromPlan,
} from './referenceProjection';

const makePlan = (): MoviePlan => {
  const base = initMoviePlan({ title: 'Neon Tide' }, { planId: 'p-refs', nowIso: '2026-01-01T00:00:00.000Z' });
  const scene = {
    id: 'scene-1',
    sequenceId: 'seq-1',
    slugline: 'INT. LIGHTHOUSE LANTERN ROOM - DUSK',
    locationName: 'Lighthouse',
    presentCharacterIds: ['char-mara'],
    blocks: [
      { id: 'b1', kind: 'action', text: 'Curved glass panes ring the brass Fresnel housing.', version: 1 },
      { id: 'b2', kind: 'dialogue', lineId: 'l1', version: 1 },
    ],
    dialogueLines: [{ id: 'l1', sceneId: 'scene-1', speakerLabel: 'MARA', surfaceText: 'Mark the time.' }],
    beatIds: [],
  } as unknown as MoviePlan['scenes'][number];
  const shot = {
    id: 'shot-1',
    shotPromptId: 'sp-1',
    sceneId: 'scene-1',
    orderInScene: 0,
    targetDurationSec: 8,
    contract: { primary_action: 'Mara scans the lamp.', lighting: 'warm sodium practicals 2200K' },
    spokenLines: [],
    soundSlice: {},
  } as unknown as MoviePlan['shots'][number];
  return { ...base, scenes: [scene], shots: [shot], characterOrder: ['char-mara'] };
};

test('deriveSceneEnvironmentInfo extracts clean room name, int/ext and time of day', () => {
  const a = deriveSceneEnvironmentInfo({ slugline: 'INT. LIGHTHOUSE LANTERN ROOM - DUSK', locationName: 'Lighthouse' });
  assert.deepEqual(a, { name: 'Lighthouse Lantern Room', intExt: 'INT', timeOfDay: 'sunset' });
  const b = deriveSceneEnvironmentInfo({ slugline: 'EXT. LIGHTHOUSE GALLERY DECK - NIGHT' });
  assert.equal(b.name, 'Lighthouse Gallery Deck');
  assert.equal(b.intExt, 'EXT');
  assert.equal(b.timeOfDay, 'night');
});

test('projectReferencesFromPlan builds character acting bible and links shots without touching media', () => {
  const plan = makePlan();
  const existingMara: ReferenceItem = {
    id: 'user-mara',
    type: 'character',
    name: 'Mara',
    description: 'user text',
    prompt: 'user prompt',
    imageUrl: 'file:///keep/mara.png',
    isGenerating: false,
    elevenLabsVoiceId: 'eleven-1',
    actingBibleLocks: ['psychology.externalWant'],
    actingBible: { psychology: { externalWant: 'LOCKED WANT' } } as unknown as ReferenceItem['actingBible'],
  };

  const res = projectReferencesFromPlan({
    plan,
    currentReferences: [existingMara],
    characterProfiles: [{
      name: 'Mara',
      speakerLabel: 'MARA',
      description: 'Keeper of Station 9, 58, weathered coastal features, charcoal waxed-canvas coat.',
      coreWant: 'Leave with a spotless record',
      defenseMechanism: 'Procedural silence',
      voiceBaseline: 'Dry low alto, measured cadence',
      neverSayList: ['I am scared'],
      signaturePhrases: ['Clean readings.'],
      dominantHand: 'left',
      restingFace: 'Unsmiling neutral mouth',
    }],
  });

  const chars = res.references.filter((r) => r.type === 'character');
  assert.equal(chars.length, 1);
  const mara = chars[0];
  assert.equal(mara.id, 'user-mara');
  assert.equal(mara.imageUrl, 'file:///keep/mara.png');
  assert.equal(mara.elevenLabsVoiceId, 'eleven-1');
  assert.equal(mara.actingBible?.psychology.externalWant, 'LOCKED WANT', 'locked path is preserved');
  assert.equal(mara.actingBible?.psychology.defenseMechanism, 'Procedural silence');
  assert.equal(mara.actingBible?.idiolect.speakerLabel, 'MARA');
  assert.deepEqual(mara.actingBible?.idiolect.neverSayList, ['I am scared']);
  assert.equal(mara.actingBible?.body.dominantHand, 'left');
  assert.equal(mara.actingBible?.voice.vocalProfile.timbre, 'Dry low alto, measured cadence');
  assert.ok(mara.prompt.includes('weathered coastal features'));
  assert.equal(mara.characterSpec?.promptOverride, true);
  assert.equal(mara.characterGoals, 'Leave with a spotless record');

  assert.equal(mara.actingBible?.nonverbal.suppressionTendency, 0.5);
  assert.ok(mara.actingBible?.gait.cadenceStepsPerSecond > 0);

  const envs = res.references.filter((r) => r.type === 'environment');
  assert.equal(envs.length, 1);
  assert.equal(envs[0].name, 'Lighthouse Lantern Room');
  assert.equal(envs[0].environmentSpec?.intExt, 'INT');
  assert.deepEqual(envs[0].environmentSpec?.lightSources, ['warm sodium practicals 2200K']);
  assert.ok(envs[0].prompt.includes('Curved glass panes'));
  assert.equal(res.environmentNameBySceneId['scene-1'], 'Lighthouse Lantern Room');
  assert.deepEqual(res.charactersBySceneId['scene-1'], ['Mara']);
});

test('projectMoviePlanToLegacy creates plan-only reference links and is idempotent', () => {
  const plan = makePlan();
  const storyBible: StoryBible = { title: 'T', logline: '', script: '', plotBeats: '', characters: [], productionGuidelines: '' };
  const first = projectMoviePlanToLegacy(plan, { storyBible, shotPrompts: [], references: [] });
  const charRefs = first.referencesNext.filter((r) => r.type === 'character');
  const envRefs = first.referencesNext.filter((r) => r.type === 'environment');
  assert.equal(charRefs.length, 1);
  assert.equal(envRefs.length, 1);
  assert.deepEqual(first.shotPromptsNext[0].characters, [charRefs[0].name]);
  assert.equal(first.shotPromptsNext[0].environment, envRefs[0].name);
  assert.deepEqual(first.storyBiblePatch.characters, [{ name: charRefs[0].name, description: charRefs[0].description }]);

  const second = projectMoviePlanToLegacy(plan, {
    storyBible: { ...storyBible, ...first.storyBiblePatch },
    shotPrompts: first.shotPromptsNext,
    references: first.referencesNext,
  });
  assert.equal(second.referencesNext.filter((r) => r.type === 'character').length, 1);
  assert.equal(second.referencesNext.filter((r) => r.type === 'environment').length, 1);
  assert.equal(second.shotPromptsNext.length, 1);
});
