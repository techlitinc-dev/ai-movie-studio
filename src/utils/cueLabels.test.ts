import test from 'node:test';
import assert from 'node:assert/strict';
import { extractCueParentheticals, normalizeCueName } from './cueLabels';

test('normalizeCueName strips repeated trailing parentheticals', () => {
  assert.equal(normalizeCueName('MARA (V.O.)'), 'MARA');
  assert.equal(normalizeCueName("  MARA  (O.S.) (CONT'D) "), 'MARA');
  assert.equal(normalizeCueName('JÜRGEN (V.O.)'), 'JÜRGEN');
  assert.equal(normalizeCueName('अरुण (V.O.)'), 'अरुण');
  assert.equal(normalizeCueName('DR.   NO'), 'DR. NO');
});

test('extractCueParentheticals returns tags in order', () => {
  assert.deepEqual(extractCueParentheticals("MARA (V.O.) (CONT'D)"), ['V.O.', "CONT'D"]);
  assert.deepEqual(extractCueParentheticals('BEN'), []);
});
