import test from 'node:test';
import assert from 'node:assert/strict';
import { computeContentHash, hashString, stableStringify } from './hash';

test('stableStringify sorts object keys recursively and omits undefined', () => {
  const a = { b: 1, a: { y: 2, x: 3, drop: undefined }, arr: [1, { z: 9, a: 8 }] };
  const b = { a: { x: 3, y: 2 }, arr: [1, { a: 8, z: 9 }], b: 1 };
  assert.equal(stableStringify(a), stableStringify(b));
  assert.equal(stableStringify([1, undefined, 3]), '[1,null,3]');
});

test('hashString and computeContentHash are deterministic hex strings', () => {
  const h1 = hashString('hello world');
  const h2 = hashString('hello world');
  const h3 = hashString('hello world!');
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
  assert.match(h1, /^[0-9a-f]{14}$/);
  assert.equal(computeContentHash({ b: 2, a: 1 }), computeContentHash({ a: 1, b: 2 }));
});
