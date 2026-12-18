import test from 'node:test';
import assert from 'node:assert/strict';
import { createCopyOnWriteDraft, produceCopyOnWrite } from './copyOnWrite';

const deepFreeze = <T>(value: T): T => {
  if (value && typeof value === 'object') {
    Object.freeze(value);
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
};

test('createCopyOnWriteDraft shares untouched branches and never mutates frozen base', () => {
  const prev = deepFreeze({
    version: 1,
    scenes: [
      { id: 's1', dialogueLines: [{ id: 'l1', subtext: 'guard' }] },
      {
        id: 's2',
        dialogueLines: [
          { id: 'l2', subtext: 'hide fear' },
          { id: 'l3', subtext: 'stay calm' },
        ],
      },
    ],
    meta: { note: 'ok' },
  });

  const handle = createCopyOnWriteDraft(prev);
  handle.draft.scenes[1].dialogueLines[0].subtext = 'reveal truth';
  const next = handle.finalize();

  assert.equal(prev.scenes[1].dialogueLines[0].subtext, 'hide fear');
  assert.equal(next.scenes[1].dialogueLines[0].subtext, 'reveal truth');
  assert.equal(next.scenes[0], prev.scenes[0]);
  assert.equal(next.meta, prev.meta);
  assert.notEqual(next.scenes[1], prev.scenes[1]);
  assert.equal(next.scenes[1].dialogueLines[1], prev.scenes[1].dialogueLines[1]);
  assert.equal(Object.getPrototypeOf(next), Object.prototype);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(next)), next);
});

test('finalize omits undefined own properties for JSON-native deepStrictEqual', () => {
  const base = { a: 1, b: 'keep' as string | undefined };
  const next = produceCopyOnWrite(base, (draft) => {
    draft.b = undefined;
    (draft as Record<string, unknown>).extra = undefined;
  });
  assert.equal('b' in next, false);
  assert.equal('extra' in next, false);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(next)), next);
});

test('array push/splice on draft leaves frozen base untouched', () => {
  const base = deepFreeze({ items: ['a', 'b', 'c'], untouched: { x: 1 } });
  const next = produceCopyOnWrite(base, (draft) => {
    draft.items.push('d');
    draft.items.splice(1, 1);
  });
  assert.deepEqual(base.items, ['a', 'b', 'c']);
  assert.deepEqual(next.items, ['a', 'c', 'd']);
  assert.equal(next.untouched, base.untouched);
});
