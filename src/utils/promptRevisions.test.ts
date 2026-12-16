import test from 'node:test';
import assert from 'node:assert/strict';

import {
  composePromptSections,
  createPromptRevision,
  parsePromptSections,
  patchPromptSection,
  verifyUntouchedSections,
} from './promptRevisions.ts';

const V1 = `SCENE CONTEXT:
Mara sits across from Jonas.

OPTICS:
47° diagonal field of view, eye level.

LIGHTING:
Single warm pendant, faces in shadow.

Final frame: Mara holds the key.`;

test('splits and recomposes block prompts preserving section bodies', () => {
  const sections = parsePromptSections(V1);
  assert.equal(sections.OPTICS, '47° diagonal field of view, eye level.');
  assert.match(sections.LIGHTING, /Single warm pendant/);
  const recomposed = composePromptSections(sections);
  assert.match(recomposed, /OPTICS:\n47° diagonal field of view/);
});

test('patchPromptSection bumps version and keeps untouched sections byte-identical', () => {
  const v1 = createPromptRevision(V1, [], 'initial', '2026-12-17T00:00:00.000Z');
  const v2 = patchPromptSection(v1, { LIGHTING: 'Hard backlight from camera-left; no flat front light.' }, 'fix flat lighting', '2026-12-17T01:00:00.000Z');
  assert.equal(v2.version, 2);
  assert.equal(v2.sections.LIGHTING, 'Hard backlight from camera-left; no flat front light.');
  assert.equal(v2.sections.OPTICS, v1.sections.OPTICS);
  assert.equal(v2.sections['SCENE CONTEXT'], v1.sections['SCENE CONTEXT']);
  assert.equal(verifyUntouchedSections(v1, v2, ['LIGHTING']), true);
  assert.equal(verifyUntouchedSections(v1, v2, ['OPTICS']), false);
});
