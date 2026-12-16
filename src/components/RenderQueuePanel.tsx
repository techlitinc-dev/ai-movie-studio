import React, { useEffect, useState } from 'react';
import type { MediaItem, ShotPrompt } from '../types';
import { getComfyWorkflow, parseComfyModelId } from '../services/comfyWorkflowStore';
import { runSavedComfyWorkflow } from '../services/comfyWorkflowRunner';
import {
  clearFinishedRenderJobs,
  enqueueRenderJobs,
  getRenderQueue,
  moveRenderJob,
  removeRenderJob,
  requestCancelRenderQueue,
  requestPauseRenderQueue,
  retryFailedRenderJobs,
  runRenderQueue,
  setContinueOnError,
  subscribeRenderQueue,
  summarizeRenderQueue,
  updateRenderJob,
} from '../services/renderQueueService';
import {
  startConfirmedPodSession,
  stopConfirmedPodSession,
} from '../services/runpodSessionRunner';

const STATUS_STYLE: Record<string, string> = {
  queued: 'text-gray-300 bg-gray-500/15',
  preparing: 'text-sky-300 bg-sky-500/15',
  'downloading-models': 'text-sky-300 bg-sky-500/15',
  rendering: 'text-indigo-300 bg-indigo-500/20 animate-pulse',
  verifying: 'text-sky-300 bg-sky-500/15',
  completed: 'text-emerald-300 bg-emerald-500/15',
  failed: 'text-red-300 bg-red-500/15',
  cancelled: 'text-gray-400 bg-gray-500/10',
};

export type RenderQueuePanelProps = {
  shots?: ShotPrompt[];
  defaultVideoModel?: string;
  onAddGeneratedMedia?: (item: MediaItem) => void;
};

export const RenderQueuePanel: React.FC<RenderQueuePanelProps> = ({ shots, defaultVideoModel, onAddGeneratedMedia }) => {
  const [queue, setQueue] = useState(getRenderQueue());
  const [open, setOpen] = useState(false);
  const [confirmingPod, setConfirmingPod] = useState(false);
  const [gpuId, setGpuId] = useState('NVIDIA GeForce RTX 5090');
  const [podImage, setPodImage] = useState('runpod/pytorch:2.4.0-py3.11-cuda12.4.1-devel-ubuntu22.04');
  const [volumeId, setVolumeId] = useState('');
  const [hourlyUsd, setHourlyUsd] = useState(0.69);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => subscribeRenderQueue(() => setQueue(getRenderQueue())), []);

  const queuedCount = queue.jobs.filter((j) => j.status === 'queued').length;
  const hasPodJobs = queue.jobs.some((j) => j.status === 'queued' && j.target === 'runpod-pod');
  const summary = summarizeRenderQueue(queue);
  const sleepBridge = () => (window as unknown as { electron?: { queue?: { setSleepBlocker?: (active: boolean) => Promise<void> } } }).electron?.queue?.setSleepBlocker;

  const handleEnqueueShots = () => {
    if (!shots?.length) return;
    const jobs = shots.flatMap((shot) => {
      const modelId = shot.workflowId
        ? (shot.workflowId.startsWith('comfyui:') ? shot.workflowId : `comfyui:${shot.workflowId}`)
        : defaultVideoModel;
      const workflowId = parseComfyModelId(modelId) || undefined;
      const workflow = workflowId ? getComfyWorkflow(workflowId) : null;
      const takes = Math.max(1, Math.round(shot.takeCount || 1));
      const prompt = shot.filmingContinuityRefinedPrompt?.trim() || shot.motionPrompt?.trim() || shot.prompt || shot.description;
      return Array.from({ length: takes }, (_, takeIndex) => ({
        label: `Shot ${shot.shot}${takes > 1 ? ` (take ${takeIndex + 1})` : ''}`,
        kind: 'video' as const,
        shotNumber: shot.shot,
        workflowId,
        modelId: workflowId ? undefined : modelId,
        target: workflow?.target || 'hosted-api' as const,
        prompt,
        referenceImages: undefined,
        overrides: shot.workflowSettingsOverride,
        seed: shot.workflowSettingsOverride?.seed as number | undefined,
        maxRetries: 1,
      }));
    });
    enqueueRenderJobs(jobs);
    setOpen(true);
  };

  const executeStart = async () => {
    setConfirmingPod(false);
    setStatusMessage(null);
    try {
      if (hasPodJobs) {
        await startConfirmedPodSession({
          name: `queue-${Date.now().toString(36)}`,
          image: podImage.trim(),
          gpuId: gpuId.trim(),
          ...(volumeId.trim() ? { networkVolumeId: volumeId.trim() } : {}),
          hourlyUsd,
          onStatus: setStatusMessage,
        });
      }
      await runRenderQueue({
        setSleepBlocker: async (active) => { await sleepBridge()?.(active); },
        executeJob: async (job) => {
          const started = Date.now();
          if (job.workflowId) {
            const workflow = getComfyWorkflow(job.workflowId);
            if (!workflow) throw new Error(`Workflow ${job.workflowId} not found.`);
            updateRenderJob(job.id, { status: 'rendering' });
            const item = await runSavedComfyWorkflow(workflow, job.prompt, {
              negativePrompt: job.negativePrompt,
              referenceImages: job.referenceImages,
              overrides: job.overrides,
              ...(job.seed !== undefined ? { seed: job.seed } : {}),
            });
            onAddGeneratedMedia?.(item);
            const costUsd = workflow.target === 'runpod-pod' ? ((Date.now() - started) / 3_600_000) * hourlyUsd : 0;
            return { resultUrl: item.url, costUsd };
          }
          throw new Error(`No ComfyUI workflow bound for ${job.label}; select ComfyUI — <Workflow Name> for this shot first.`);
        },
        onQueueDrained: async () => {
          await stopConfirmedPodSession();
        },
      });
      setStatusMessage('Queue finished. Review the summary below.');
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'Queue failed.');
      await stopConfirmedPodSession().catch(() => {});
    }
  };

  return (
    <div className="app-card mb-4 overflow-hidden" data-automation-id="render-queue-panel">
      <button type="button" className="w-full flex items-center justify-between px-4 py-2.5 text-left" onClick={() => setOpen((v) => !v)}>
        <div>
          <span className="text-sm font-bold text-gray-100">Overnight Render Queue</span>
          <span className="text-xs app-muted ml-2">
            {queue.status === 'running' ? 'Rendering…' : `${queuedCount} queued · ${queue.jobs.length} total`}
          </span>
        </div>
        <span className="text-xs text-indigo-300">{open ? 'Hide ▲' : 'Open ▼'}</span>
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-3 border-t app-divider">
          <div className="flex flex-wrap items-center gap-2 pt-3">
            {shots && (
              <button type="button" className="app-button app-secondary text-xs" onClick={handleEnqueueShots} disabled={queue.status === 'running'}>
                + Queue Visible Shots ({shots.length})
              </button>
            )}
            {queue.status === 'running' ? (
              <>
                <button type="button" className="app-button app-secondary text-xs" onClick={requestPauseRenderQueue}>Pause after current</button>
                <button type="button" className="app-button text-xs text-red-300" onClick={requestCancelRenderQueue}>Cancel queue</button>
              </>
            ) : (
              <button
                type="button"
                className="app-button app-primary text-xs"
                disabled={queuedCount === 0}
                onClick={() => (hasPodJobs ? setConfirmingPod(true) : void executeStart())}
              >
                {queue.status === 'paused' ? 'Resume Queue' : 'Start Queue'}
              </button>
            )}
            <button type="button" className="app-button app-secondary text-xs" onClick={retryFailedRenderJobs} disabled={queue.status === 'running'}>Retry failed</button>
            <button type="button" className="app-button app-secondary text-xs" onClick={clearFinishedRenderJobs} disabled={queue.status === 'running'}>Clear finished</button>
            <label className="flex items-center gap-1.5 text-[11px] app-muted ml-auto">
              <input type="checkbox" checked={queue.continueOnError} onChange={(e) => setContinueOnError(e.target.checked)} />
              Continue on error
            </label>
          </div>

          {confirmingPod && (
            <div className="app-card p-3 space-y-2 border-indigo-500/40">
              <div className="text-xs font-semibold text-indigo-200">Confirm cloud pod for this batch (deleted automatically when the queue drains or after 10 min idle)</div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <label className="text-[11px] app-muted">GPU ID
                  <input value={gpuId} onChange={(e) => setGpuId(e.target.value)} className="app-select w-full mt-1 text-xs" />
                </label>
                <label className="text-[11px] app-muted">Network Volume ID (optional)
                  <input value={volumeId} onChange={(e) => setVolumeId(e.target.value)} className="app-select w-full mt-1 text-xs" placeholder="vol_…" />
                </label>
                <label className="text-[11px] app-muted md:col-span-2">Docker image
                  <input value={podImage} onChange={(e) => setPodImage(e.target.value)} className="app-select w-full mt-1 text-xs" />
                </label>
                <label className="text-[11px] app-muted">Estimated GPU $/hr
                  <input type="number" step={0.01} value={hourlyUsd} onChange={(e) => setHourlyUsd(Number(e.target.value) || 0)} className="app-select w-full mt-1 text-xs" />
                </label>
              </div>
              <div className="flex gap-2 justify-end">
                <button type="button" className="app-button text-xs" onClick={() => setConfirmingPod(false)}>Cancel</button>
                <button type="button" className="app-button app-primary text-xs" onClick={() => void executeStart()}>Create Pod &amp; Run Queue</button>
              </div>
            </div>
          )}

          {statusMessage && <p className="text-[11px] text-sky-300">{statusMessage}</p>}

          <div className="space-y-1 max-h-64 overflow-y-auto">
            {queue.jobs.map((job, index) => (
              <div key={job.id} className="flex items-center gap-2 px-2 py-1.5 rounded bg-black/20 text-xs">
                <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${STATUS_STYLE[job.status] || ''}`}>{job.status}</span>
                <span className="flex-1 truncate text-gray-200" title={job.error || job.prompt}>{job.label}</span>
                <span className="text-[10px] app-muted">{job.workflowId ? 'ComfyUI' : job.target}</span>
                {job.costUsd > 0 && <span className="text-[10px] text-emerald-300">${job.costUsd.toFixed(4)}</span>}
                <button type="button" className="px-1 app-muted hover:text-white" disabled={index === 0 || queue.status === 'running'} onClick={() => moveRenderJob(job.id, -1)}>↑</button>
                <button type="button" className="px-1 app-muted hover:text-white" disabled={index === queue.jobs.length - 1 || queue.status === 'running'} onClick={() => moveRenderJob(job.id, 1)}>↓</button>
                <button type="button" className="px-1 app-muted hover:text-red-300" disabled={queue.status === 'running'} onClick={() => removeRenderJob(job.id)}>×</button>
              </div>
            ))}
            {queue.jobs.length === 0 && <p className="text-xs app-muted py-2">Queue is empty. Configure your shots and click "Queue Visible Shots".</p>}
          </div>

          {queue.status === 'completed' && queue.jobs.length > 0 && (
            <pre className="text-[11px] text-gray-300 bg-black/30 rounded p-2 whitespace-pre-wrap">{summary.lines.join('\n')}</pre>
          )}
        </div>
      )}
    </div>
  );
};

export default RenderQueuePanel;
