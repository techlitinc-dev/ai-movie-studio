import test from 'node:test';
import assert from 'node:assert/strict';
import type { ReferenceItem } from '../types.ts';
import { buildLookDevelopmentShot, createLegacyLookProfile } from './lookDevelopment.ts';

const references: ReferenceItem[] = [
  { id: 'c1', type: 'character', name: 'Mara', description: '', prompt: '', imageUrl: null },
  { id: 'e1', type: 'environment', name: 'Lighthouse', description: '', prompt: '', imageUrl: null },
  { id: 'p1', type: 'prop', name: 'Tide chart', description: '', prompt: '', imageUrl: null },
];

test('storyboard look run binds cast, location, look, and source image', () => {
  const look = { ...createLegacyLookProfile(null), id: 'look-master', name: 'Coastal Noir' };
  const shot = buildLookDevelopmentShot({ look, kind: 'storyboard', references, sourceMedia: { id: 'm1', name: 'Source', type: 'image', url: 'file:///source.png', source: 'upload' } });
  assert.equal(shot.lookId, 'look-master');
  assert.deepEqual(shot.characters, ['Mara']);
  assert.equal(shot.environment, 'Lighthouse');
  assert.equal(shot.startFrameUrl, 'file:///source.png');
  assert.match(shot.description, /storyboard validation frame for Coastal Noir/);
});

test('prop look run binds only hero props and does not require a source frame', () => {
  const shot = buildLookDevelopmentShot({ look: createLegacyLookProfile(null), kind: 'prop', references });
  assert.deepEqual(shot.products, ['Tide chart']);
  assert.deepEqual(shot.characters, []);
  assert.equal(shot.environment, null);
  assert.equal(shot.startFrameUrl, undefined);
});
