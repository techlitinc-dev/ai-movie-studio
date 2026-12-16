import type { ComfyRenderTarget } from './comfyWorkflow.ts';
import type { ReferenceImageInput } from './comfyWorkflowRunner.ts';

export const RENDER_QUEUE_STORAGE_KEY = 'aims_render_queue_v1';

export type RenderJobStatus =
  | 'queued'
  | 'preparing'
  | 'downloading-models'
  | 'rendering'
  | 'verifying'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type RenderTarget = ComfyRenderTarget | 'hosted-api';

export type RenderJob = {
  id: string;
  label: string;
  kind: 'image' | 'video';
  shotNumber?: number;
  workflowId?: string;
  modelId?: string;
  target: RenderTarget;
  prompt: string;
  negativePrompt?: string;
  referenceImages?: ReferenceImageInput[];
  overrides?: Record<string, unknown>;
  seed?: number;
  status: RenderJobStatus;
  attempts: number;
  maxRetries: number;
  costUsd: number;
  startedAt?: number;
  finishedAt?: number;
  resultUrl?: string;
  error?: string;
};

export type RenderQueueState = {
  jobs: RenderJob[];
  status: 'idle' | 'running' | 'paused' | 'completed';
  continueOnError: boolean;
  startedAt?: number;
  finishedAt?: number;
};

export type RenderQueueSummary = {
  total: number;
  completed: number;
  failed: number;
  cancelled: number;
  totalCostUsd: number;
  durationMs: number;
  lines: string[];
};

export type QueueJobResult = { resultUrl?: string; costUsd?: number };

export type RunQueueOptions = {
  executeJob: (job: RenderJob, index: number) => Promise<QueueJobResult>;
  onJobCompleted?: (job: RenderJob, result: QueueJobResult) => Promise<void> | void;
  onQueueDrained?: () => Promise<void> | void;
  setSleepBlocker?: (active: boolean) => Promise<void> | void;
  now?: () => number;
};

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

const memoryFallback = new Map<string, string>();
const listeners = new Set<() => void>();
let runnerToken = 0;
let pauseRequested = false;

const getStorage = (): StorageLike => {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch { /* unavailable */ }
  return {
    getItem: (key: string) => memoryFallback.get(key) ?? null,
    setItem: (key: string, value: string) => { memoryFallback.set(key, value); },
  };
};

const EMPTY_QUEUE: RenderQueueState = { jobs: [], status: 'idle', continueOnError: true };

const readState = (): RenderQueueState => {
  try {
    const parsed = JSON.parse(getStorage().getItem(RENDER_QUEUE_STORAGE_KEY) || 'null');
    if (!parsed || !Array.isArray(parsed.jobs)) return { ...EMPTY_QUEUE };
    return {
      ...EMPTY_QUEUE,
      ...parsed,
      status: parsed.status === 'running' ? 'paused' : parsed.status,
    };
  } catch {
    return { ...EMPTY_QUEUE };
  }
};

let state: RenderQueueState = readState();

const emit = () => {
  getStorage().setItem(RENDER_QUEUE_STORAGE_KEY, JSON.stringify(state));
  listeners.forEach((listener) => {
    try { listener(); } catch { /* listener error */ }
  });
};

export const getRenderQueue = (): RenderQueueState => state;

export const subscribeRenderQueue = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const enqueueRenderJobs = (
  jobs: Array<Omit<RenderJob, 'id' | 'status' | 'attempts' | 'costUsd'> & { id?: string }>,
): RenderJob[] => {
  const created = jobs.map((job, index) => ({
    ...job,
    maxRetries: Number.isFinite(job.maxRetries) ? Math.max(0, job.maxRetries) : 1,
    id: job.id || `job-${Date.now().toString(36)}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    status: 'queued' as const,
    attempts: 0,
    costUsd: 0,
  }));
  state = { ...state, jobs: [...state.jobs, ...created], status: state.status === 'completed' ? 'idle' : state.status };
  emit();
  return created;
};

export const updateRenderJob = (id: string, patch: Partial<RenderJob>) => {
  state = { ...state, jobs: state.jobs.map((job) => (job.id === id ? { ...job, ...patch } : job)) };
  emit();
};

export const removeRenderJob = (id: string) => {
  state = { ...state, jobs: state.jobs.filter((job) => job.id !== id || job.status === 'rendering') };
  emit();
};

export const moveRenderJob = (id: string, direction: -1 | 1) => {
  const index = state.jobs.findIndex((job) => job.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= state.jobs.length) return;
  const jobs = [...state.jobs];
  [jobs[index], jobs[target]] = [jobs[target], jobs[index]];
  state = { ...state, jobs };
  emit();
};

export const retryFailedRenderJobs = () => {
  state = {
    ...state,
    status: 'idle',
    jobs: state.jobs.map((job) => (job.status === 'failed' || job.status === 'cancelled'
      ? { ...job, status: 'queued' as const, attempts: 0, error: undefined, finishedAt: undefined }
      : job)),
  };
  emit();
};

export const clearFinishedRenderJobs = () => {
  state = { ...state, jobs: state.jobs.filter((job) => job.status === 'queued' || job.status === 'rendering') };
  emit();
};

export const requestPauseRenderQueue = () => {
  pauseRequested = true;
  if (state.status === 'running') state = { ...state, status: 'paused' };
  emit();
};

export const requestCancelRenderQueue = () => {
  pauseRequested = true;
  runnerToken += 1;
  state = {
    ...state,
    status: 'paused',
    jobs: state.jobs.map((job) => (job.status === 'queued' ? { ...job, status: 'cancelled' as const, finishedAt: Date.now() } : job)),
  };
  emit();
};

export const setContinueOnError = (continueOnError: boolean) => {
  state = { ...state, continueOnError };
  emit();
};

export const summarizeRenderQueue = (snapshot: RenderQueueState = state, nowMs = Date.now()): RenderQueueSummary => {
  const completed = snapshot.jobs.filter((j) => j.status === 'completed').length;
  const failed = snapshot.jobs.filter((j) => j.status === 'failed').length;
  const cancelled = snapshot.jobs.filter((j) => j.status === 'cancelled').length;
  const totalCostUsd = Math.round(snapshot.jobs.reduce((sum, j) => sum + (j.costUsd || 0), 0) * 10000) / 10000;
  const end = snapshot.finishedAt || nowMs;
  const durationMs = snapshot.startedAt ? Math.max(0, end - snapshot.startedAt) : 0;
  const total = snapshot.jobs.length;
  const lines = [
    `Render queue: ${completed}/${total} completed, ${failed} failed, ${cancelled} cancelled.`,
    `Cloud spend: $${totalCostUsd.toFixed(4)} · Duration: ${Math.round(durationMs / 1000)}s.`,
    ...snapshot.jobs.map((job) => `${job.status.toUpperCase()} · ${job.label}${job.error && job.status === 'failed' ? ` — ${job.error}` : ''}`),
  ];
  return { total, completed, failed, cancelled, totalCostUsd, durationMs, lines };
};

/** Runs queued jobs sequentially. Continue-on-error is on by default; warm-pod cleanup runs when the queue drains. */
export const runRenderQueue = async (opts: RunQueueOptions): Promise<RenderQueueSummary> => {
  if (state.status === 'running') throw new Error('Render queue is already running.');
  const token = ++runnerToken;
  pauseRequested = false;
  const now = opts.now || Date.now;
  state = { ...state, status: 'running', startedAt: state.startedAt || now(), finishedAt: undefined };
  emit();
  await opts.setSleepBlocker?.(true);

  try {
    while (token === runnerToken && !pauseRequested) {
      const nextIndex = state.jobs.findIndex((job) => job.status === 'queued');
      if (nextIndex < 0) break;
      const job = state.jobs[nextIndex];
      updateRenderJob(job.id, { status: 'preparing', startedAt: job.startedAt || now(), error: undefined });

      let succeeded = false;
      const maxAttempts = Math.max(1, job.maxRetries + 1);
      for (let attempt = 1; attempt <= maxAttempts && token === runnerToken && !pauseRequested; attempt += 1) {
        updateRenderJob(job.id, { status: 'rendering', attempts: attempt });
        try {
          const result = await opts.executeJob({ ...job, attempts: attempt }, nextIndex);
          updateRenderJob(job.id, {
            status: 'completed',
            resultUrl: result.resultUrl,
            costUsd: Math.round(((state.jobs.find((j) => j.id === job.id)?.costUsd || 0) + (result.costUsd || 0)) * 10000) / 10000,
            finishedAt: now(),
          });
          await opts.onJobCompleted?.(state.jobs.find((j) => j.id === job.id)!, result);
          succeeded = true;
          break;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (attempt >= maxAttempts) {
            updateRenderJob(job.id, { status: 'failed', error: message, finishedAt: now() });
          } else {
            updateRenderJob(job.id, { status: 'queued', error: `Retrying after: ${message}` });
          }
        }
      }

      if (!succeeded && token === runnerToken && !pauseRequested) {
        const failedJob = state.jobs.find((j) => j.id === job.id);
        if (failedJob?.status !== 'failed') updateRenderJob(job.id, { status: 'failed', finishedAt: now() });
        if (!state.continueOnError) break;
      }
    }
  } finally {
    await opts.onQueueDrained?.();
    await opts.setSleepBlocker?.(false);
    const hasRemaining = state.jobs.some((job) => job.status === 'queued');
    state = {
      ...state,
      status: hasRemaining ? 'paused' : 'completed',
      finishedAt: hasRemaining ? state.finishedAt : now(),
    };
    emit();
  }
  return summarizeRenderQueue(state, now());
};
