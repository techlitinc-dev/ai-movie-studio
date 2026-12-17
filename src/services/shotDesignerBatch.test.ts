import test from 'node:test';
import assert from 'node:assert/strict';
import { runShotDesignerBatch } from './shotDesignerBatch.ts';

test('batch executes jobs sequentially and isolates failures', async () => {
  const events: string[] = [];
  const result = await runShotDesignerBatch({
    jobs: [{ shotNumber: 1, beatId: 'b1' }, { shotNumber: 1, beatId: 'b2' }, { shotNumber: 2, beatId: 'b3' }],
    isCancelled: () => false,
    onJobStart: (job) => events.push(`start:${job.beatId}`),
    run: async (job) => {
      events.push(`run:${job.beatId}`);
      if (job.beatId === 'b2') throw new Error('Provider failed');
    },
    onJobSuccess: (job) => events.push(`ready:${job.beatId}`),
    onJobError: (job) => events.push(`error:${job.beatId}`),
  });
  assert.deepEqual(result, { completed: 2, failed: 1, cancelled: false });
  assert.deepEqual(events, ['start:b1', 'run:b1', 'ready:b1', 'start:b2', 'run:b2', 'error:b2', 'start:b3', 'run:b3', 'ready:b3']);
});

test('batch stops before the next job when cancelled and preserves completed work', async () => {
  let cancelled = false;
  const completed: string[] = [];
  const result = await runShotDesignerBatch({
    jobs: [{ shotNumber: 1, beatId: 'b1' }, { shotNumber: 1, beatId: 'b2' }],
    isCancelled: () => cancelled,
    run: async (job) => {
      completed.push(job.beatId);
      cancelled = true;
    },
  });
  assert.deepEqual(completed, ['b1']);
  assert.deepEqual(result, { completed: 1, failed: 0, cancelled: true });
});
