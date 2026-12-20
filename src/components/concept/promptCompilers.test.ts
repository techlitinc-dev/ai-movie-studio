import test from 'node:test';
import assert from 'node:assert/strict';
import type { ReferenceItem } from '../../types.ts';
import { compileCharacterPrompt, compileEnvironmentPrompt } from './promptCompilers.ts';

const baseReference = (type: ReferenceItem['type']): ReferenceItem => ({
  id: `${type}-1`,
  type,
  name: type === 'character' ? 'Mara' : 'Pier 4',
  description: 'Legacy description',
  prompt: 'Legacy authored prompt',
  imageUrl: null,
  isGenerating: false,
});

test('legacy character references compile without losing authored text', () => {
  const reference = { ...baseReference('character'), designNotes: 'Waxed canvas and brass fasteners' };
  const compiled = compileCharacterPrompt(reference);
  assert.equal(compiled.prompt, 'Legacy authored prompt. Waxed canvas and brass fasteners');
  assert.equal(compiled.negativePrompt, '');
});

test('structured character traits compile deterministically with legacy design notes', () => {
  const reference: ReferenceItem = {
    ...baseReference('character'),
    designNotes: 'Weathered indigo work jacket',
    consistencyLocks: ['silver signet ring'],
    characterSpec: {
      archetype: 'lead',
      ageRange: '25–32',
      build: 'athletic',
      eyeColor: 'dark hazel',
      hairStyle: 'loose waves',
      distinctiveMarks: ['freckles'],
      framing: 'three-quarter body',
      lens: '85mm',
      colorPalette: ['#2cc9ff', '#e5e7eb'],
      negativePrompt: 'waxy skin, extra fingers',
    },
  };
  const first = compileCharacterPrompt(reference);
  const second = compileCharacterPrompt(reference);
  assert.equal(first.prompt, second.prompt);
  assert.match(first.prompt, /^Character concept: Mara/);
  assert.match(first.prompt, /Archetype: lead/);
  assert.match(first.prompt, /Distinctive marks: freckles/);
  assert.match(first.prompt, /Weathered indigo work jacket/);
  assert.match(first.prompt, /Lens: 85mm/);
  assert.equal(first.negativePrompt, 'waxy skin, extra fingers');
  assert.ok(first.suggestedLocks.includes('freckles'));
  assert.ok(first.suggestedLocks.includes('silver signet ring'));
});

test('manual character override keeps the automatic compiler available for returning to auto mode', () => {
  const reference: ReferenceItem = {
    ...baseReference('character'),
    prompt: 'My hand-edited prompt',
    characterSpec: { ageRange: '40s', promptOverride: true },
  };
  assert.match(compileCharacterPrompt(reference).prompt, /Age range: 40s/);
});

test('environment setting, atmosphere, dressing and camera compile in stable order', () => {
  const reference: ReferenceItem = {
    ...baseReference('environment'),
    description: 'A ferry terminal above a tidal river',
    environmentSpec: {
      intExt: 'INT/EXT',
      locationType: 'ferry terminal',
      era: 'late 1970s',
      weather: 'rain',
      lightSources: ['sodium lamps', 'ticket booth practicals'],
      materials: ['wet concrete', 'painted steel'],
      wearLevel: 'weathered',
      landmarks: 'clock visible from the gangway',
      lens: '24mm',
      framing: 'wide establishing',
      negativePrompt: 'modern signage, distorted architecture',
    },
  };
  const compiled = compileEnvironmentPrompt(reference);
  assert.match(compiled.prompt, /Interior \/ exterior: INT\/EXT/);
  assert.match(compiled.prompt, /Weather: rain/);
  assert.match(compiled.prompt, /Materials: wet concrete, painted steel/);
  assert.match(compiled.prompt, /A ferry terminal above a tidal river/);
  assert.match(compiled.prompt, /Lens: 24mm/);
  assert.ok(compiled.prompt.indexOf('Weather: rain') < compiled.prompt.indexOf('Materials: wet concrete'));
  assert.equal(compiled.negativePrompt, 'modern signage, distorted architecture');
  assert.deepEqual(compiled.suggestedLocks, ['clock visible from the gangway']);
});
