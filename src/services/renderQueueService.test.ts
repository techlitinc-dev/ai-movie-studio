import test from 'node:test';
import assert from 'node:assert/strict';

import {
  enqueueRenderJobs,
  getRenderQueue,
  moveRenderJob,
  removeRenderJob,
  requestPauseRenderQueue,
  retryFailedRenderJobs,
  runRenderQueue,
  setContinueOnError,
  summarizeRenderQueue,
} from './renderQueueService.ts';

const resetQueue = () => {
  getRenderQueue().jobs.slice().forEach((job) => removeRenderJob(job.id));
  retryFailedRenderJobs();
  return getRenderQueue();
};

test('overnight queue retries a failed job once, continues to next jobs, and runs drain cleanup + sleep blocker', async () => {
  resetQueue();
  setContinueOnError(true);
  enqueueRenderJobs([
    { label: 'Shot 50A', kind: 'video', target: 'runpod-pod', workflowId: 'wf-h3', prompt: 'A' },
    { label: 'Shot 50B (flaky)', kind: 'video', target: 'runpod-pod', workflowId: 'wf-h3-flf', prompt: 'B', maxRetries: 1 },
    { label: 'Shot 50C (always fails)', kind: 'video', target: 'hosted-endpoint', prompt: 'C', maxRetries: 0 },
    { label: 'Shot 50D', kind: 'image', target: 'hosted-endpoint', prompt: 'D' },
  ]);

  const executed: string[] = [];
  const events: string[] = [];
  let clock = 1000;
  const summary = await runRenderQueue({
    now: () => (clock += 1000),
    setSleepBlocker: (active) => { events.push(`sleep:${active}`); },
    onQueueDrained: () => { events.push('pod:terminate'); },
    executeJob: async (job) => {
      executed.push(`${job.label}#${job.attempts}`);
      if (job.label.includes('flaky') && job.attempts === 1) throw new Error('transient OOM');
      if (job.label.includes('always fails')) throw new Error('bad workflow');
      return { resultUrl: `https://cdn/${job.id}.mp4`, costUsd: 0.25 };
    },
  });

  assert.deepEqual(executed, [
    'Shot 50A#1',
    'Shot 50B (flaky)#1',
    'Shot 50B (flaky)#2',
    'Shot 50C (always fails)#1',
    'Shot 50D#1',
  ]);
  assert.deepEqual(events, ['sleep:true', 'pod:terminate', 'sleep:false']);
  assert.equal(summary.total, 4);
  assert.equal(summary.completed, 3);
  assert.equal(summary.failed, 1);
  assert.equal(summary.totalCostUsd, 0.75);
  assert.equal(getRenderQueue().status, 'completed');
  assert.equal(getRenderQueue().jobs[1].status, 'completed', 'flaky job succeeded on retry');
  assert.match(getRenderQueue().jobs[2].error || '', /bad workflow/);
});

test('pause stops after current job and keeps remaining jobs queued', async () => {
  resetQueue();
  enqueueRenderJobs([
    { label: 'One', kind: 'image', target: 'hosted-endpoint', prompt: '1' },
    { label: 'Two', kind: 'image', target: 'hosted-endpoint', prompt: '2' },
  ]);
  const summary = await runRenderQueue({
    executeJob: async (job) => {
      if (job.label === 'One') requestPauseRenderQueue();
      return {};
    },
  });
  assert.equal(summary.completed, 1);
  assert.equal(getRenderQueue().status, 'paused');
  assert.equal(getRenderQueue().jobs[1].status, 'queued');
});

test('reorder and retryFailed prepare jobs for another run', async () => {
  resetQueue();
  retryFailedRenderJobs();
  const [a, b] = enqueueRenderJobs([
    { label: 'A', kind: 'image', target: 'hosted-endpoint', prompt: 'a' },
    { label: 'B', kind: 'image', target: 'hosted-endpoint', prompt: 'b' },
  ]);
  moveRenderJob(b.id, -1);
  assert.deepEqual(getRenderQueue().jobs.map((j) => j.label), ['B', 'A']);
  await runRenderQueue({ executeJob: async () => { throw new Error('offline'); } });
  assert.equal(summarizeRenderQueue().failed, 2);
  retryFailedRenderJobs();
  assert.equal(getRenderQueue().jobs.every((j) => j.status === 'queued'), true);
  assert.ok(a.id);
});
