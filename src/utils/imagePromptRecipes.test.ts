import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildLocationViewChangePrompt,
  buildPaletteWrapper,
  buildSurgicalEditPrompt,
  buildTextureRestorePrompt,
  lintImagePrompt,
} from './imagePromptRecipes.ts';
import { extractImageUrl } from '../services/runpodImageService.ts';

test('surgical edit prompt locks everything except the single change', () => {
  const prompt = buildSurgicalEditPrompt({
    goal: 'remove the lamppost',
    change: 'remove the lamppost',
    fill: 'continuous brick wall behind',
  });
  assert.match(prompt, /^Edit the image: remove the lamppost\./);
  assert.match(prompt, /CHANGE: remove the lamppost \(continuous brick wall behind\)\./);
  assert.match(prompt, /PRESERVE EXACTLY:\n- face, identity/);
  assert.match(prompt, /ONLY CHANGE: .*\n?100% identical otherwise\./s);
});

test('texture and view-change builders use CHANGE / PRESERVE EXACTLY', () => {
  assert.match(buildTextureRestorePrompt(['skin pores', 'fabric weave']), /CHANGE: restore natural micro-texture on skin pores, fabric weave/);
  assert.match(buildLocationViewChangePrompt({ goal: 'reverse angle', objectMoves: ['sofa on right → LEFT'] }), /sofa on right → LEFT/);
});

test('palette wrapper uses 60/30/10 percentages', () => {
  assert.equal(buildPaletteWrapper({ dominant: 'warm ochre', secondary: 'deep charcoal', accent: 'rust-red' }), 'Refined cinematic colour palette of 60% warm ochre, 30% deep charcoal, 10% rust-red, restrained naturalistic grading, soft low contrast.');
});

test('image linter flags params, NOT-stacks, sheet triggers, and rule of thirds', () => {
  const bad = lintImagePrompt('painterly character reference sheet --ar 16:9, not cartoon, not anime', { isSheet: true });
  const rules = bad.map((i) => i.rule);
  assert.ok(rules.includes('params'));
  assert.ok(rules.includes('positive'));
  assert.ok(rules.includes('illustration-drift'));
  assert.ok(!rules.includes('composition'), 'sheets are exempt from rule of thirds');

  const clean = lintImagePrompt('A lone figure on a ridge at dawn, rule of thirds.');
  assert.deepEqual(clean, []);
});

test('extractImageUrl parses worker-comfyui v5 base64 and s3_url outputs', () => {
  assert.equal(
    extractImageUrl({ images: [{ filename: 'a.png', type: 'base64', data: 'iVBORw0KGgo=' }] }),
    'data:image/png;base64,iVBORw0KGgo=',
  );
  assert.equal(
    extractImageUrl({ images: [{ filename: 'a.png', type: 's3_url', data: 'https://example.com/a.png' }] }),
    'https://example.com/a.png',
  );
});
