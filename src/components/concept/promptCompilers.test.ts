import test from 'node:test';
import assert from 'node:assert/strict';
import type { ReferenceItem } from '../../types.ts';
import {
  DEFAULT_EXPRESSION_PACK_IDS,
  buildExpressionVariantPrompt,
  compileCharacterPrompt,
  compileEnvironmentPrompt,
  resolveExpressionTargets,
} from './promptCompilers.ts';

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

test('character expression controls compile muscle cues, intensity and facial detail', () => {
  const reference: ReferenceItem = {
    ...baseReference('character'),
    characterSpec: {
      defaultExpression: 'Joy',
      expressionIntensity: 4,
      gazeDirection: 'direct into lens',
      browPosition: 'slightly raised',
      mouthState: 'open smile',
      expressionNotes: 'laughing through tears at a reunion',
      pose: 'three-quarter stance',
    },
  };
  const compiled = compileCharacterPrompt(reference);
  assert.match(compiled.prompt, /Expression: Joy/);
  assert.match(compiled.prompt, /Expression cues: Genuine Duchenne smile/);
  assert.match(compiled.prompt, /Expression intensity: strong expressive emotion/);
  assert.match(compiled.prompt, /Gaze \/ eye focus: direct into lens/);
  assert.match(compiled.prompt, /Brow position and tension: slightly raised/);
  assert.match(compiled.prompt, /Mouth state: open smile/);
  assert.match(compiled.prompt, /Acting nuance: laughing through tears at a reunion/);
  assert.ok(compiled.prompt.indexOf('Expression: Joy') < compiled.prompt.indexOf('Pose: three-quarter stance'));
});

test('expression variant prompt drops master expression conflicts and locks identity', () => {
  const reference: ReferenceItem = {
    ...baseReference('character'),
    description: 'Weathered sea captain with grey beard',
    characterSpec: {
      ageRange: '55',
      eyeColor: 'ice blue',
      defaultExpression: 'Neutral',
      framing: 'full body',
      expressionIntensity: 5,
      expressionNotes: 'controlled fury underneath',
      negativePrompt: 'cartoon, extra teeth',
    },
  };
  const target = resolveExpressionTargets(reference).find((item) => item.id === 'anger') || {
    id: 'anger',
    label: 'Anger',
    prompt: 'Brows lowered and drawn together',
  };
  const prompt = buildExpressionVariantPrompt(reference, target);
  assert.doesNotMatch(prompt, /Expression: Neutral/);
  assert.doesNotMatch(prompt, /Framing: full body/);
  assert.match(prompt, /Eye color: ice blue/);
  assert.match(prompt, /Facial expression: Anger — Brows lowered and drawn together/);
  assert.match(prompt, /exact same character/);
  assert.match(prompt, /Intensity: extreme heightened emotional intensity/);
  assert.match(prompt, /Acting nuance: controlled fury underneath/);
  assert.match(prompt, /Avoid: cartoon, extra teeth/);
});

test('resolveExpressionTargets honors explicit selection, custom expressions and existing set items', () => {
  const defaultRef = baseReference('character');
  assert.deepEqual(
    resolveExpressionTargets(defaultRef).map((item) => item.id),
    DEFAULT_EXPRESSION_PACK_IDS,
  );

  const customRef: ReferenceItem = {
    ...baseReference('character'),
    characterSpec: { expressions: [], customExpressions: ['Bittersweet smile', 'bittersweet smile'] },
    expressionSet: [{ id: 'manual-1', label: 'Wry grin', url: 'data:image/png;base64,abc' }],
  };
  const targets = resolveExpressionTargets(customRef);
  assert.equal(targets.length, 2);
  assert.equal(targets[0].label, 'Bittersweet smile');
  assert.equal(targets[0].isCustom, true);
  assert.equal(targets[1].label, 'Wry grin');
  assert.equal(targets[1].id, 'manual-1');
});
