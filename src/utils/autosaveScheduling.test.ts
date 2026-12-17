import test from 'node:test';
import assert from 'node:assert/strict';
import { getAutosaveDelayMs } from './autosaveScheduling.ts';

test('autosave schedules a trailing save beyond the minimum interval', () => {
  const delay = getAutosaveDelayMs(20_000, 60_000, 10_000, 20_000);
  assert.equal(delay, 50_050);
});

test('autosave uses the edit debounce when the minimum interval has elapsed', () => {
  assert.equal(getAutosaveDelayMs(20_000, 60_000, 0, 120_000), 20_000);
  assert.equal(getAutosaveDelayMs(3_000, 15_000, 120_000, 120_000), 15_050);
});
