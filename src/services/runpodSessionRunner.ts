import type { MediaItem } from '../types';
import { submitComfyWorkflow } from './comfyUiService.ts';
import { registerPodWorkflowExecutor, type ReferenceImageInput } from './comfyWorkflowRunner.ts';
import type { SavedComfyWorkflow } from './comfyWorkflow.ts';
import {
  buildPodBootstrapScript,
  createPod,
  extendPodLease,
  terminatePod,
  type CustomNodeSpec,
  type ModelDownloadSpec,
} from './runpodPodService.ts';

export type ConfirmedPodConfig = {
  name: string;
  image: string;
  gpuId: string;
  gpuCount?: number;
  dataCenterId?: string;
  networkVolumeId?: string;
  models?: ModelDownloadSpec[];
  customNodes?: CustomNodeSpec[];
  hfToken?: string;
  reaperApiKey?: string;
  hourlyUsd?: number;
  bootTimeoutMs?: number;
  apiKey?: string;
  onStatus?: (message: string) => void;
};

type ActiveSession = {
  podId: string;
  baseUrl: string;
  hourlyUsd: number;
  heartbeat: ReturnType<typeof setInterval>;
};

let activeSession: ActiveSession | null = null;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const getActivePodSession = () => activeSession ? { podId: activeSession.podId, baseUrl: activeSession.baseUrl } : null;

/**
 * Creates a pod ONLY after explicit user confirmation, waits for ComfyUI, and routes
 * pod-backed workflows to it. Call stopConfirmedPodSession() when the queue drains.
 */
export const startConfirmedPodSession = async (config: ConfirmedPodConfig): Promise<{ podId: string; baseUrl: string }> => {
  if (activeSession) return { podId: activeSession.podId, baseUrl: activeSession.baseUrl };
  const status = config.onStatus || (() => {});
  const bootstrap = buildPodBootstrapScript({
    models: config.models || [],
    customNodes: config.customNodes || [],
    enableWatchdog: true,
  });

  status('Creating RunPod pod…');
  const pod = await createPod({
    name: config.name,
    image: config.image,
    gpuId: config.gpuId,
    gpuCount: config.gpuCount,
    dataCenterId: config.dataCenterId,
    networkVolumeId: config.networkVolumeId,
    args: `bash -lc ${JSON.stringify(bootstrap)}`,
    env: {
      ...(config.hfToken ? { HF_TOKEN: config.hfToken } : {}),
      ...(config.reaperApiKey ? { AIMS_REAPER_KEY: config.reaperApiKey } : {}),
    },
  }, { apiKey: config.apiKey });

  const baseUrl = `https://${pod.id}-8188.proxy.runpod.net`;
  const deadline = Date.now() + (config.bootTimeoutMs ?? 10 * 60 * 1000);
  status(`Pod ${pod.id} starting; installing nodes and checking models…`);

  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/system_stats`);
      if (res.ok) break;
    } catch { /* pod still booting */ }
    await extendPodLease(pod.id, { apiKey: config.apiKey }).catch(() => {});
    await sleep(5000);
  }

  const heartbeat = setInterval(() => {
    extendPodLease(pod.id, { apiKey: config.apiKey }).catch(() => {});
  }, 2 * 60 * 1000);

  activeSession = { podId: pod.id, baseUrl, hourlyUsd: config.hourlyUsd || 0, heartbeat };

  registerPodWorkflowExecutor(async (
    workflow: SavedComfyWorkflow,
    patchedGraph: Record<string, unknown>,
    _references: ReferenceImageInput[],
  ): Promise<MediaItem> => {
    if (!activeSession) throw new Error('RunPod session is not active.');
    const started = Date.now();
    const result = await submitComfyWorkflow(activeSession.baseUrl, patchedGraph, {
      preferredKind: workflow.kind === 'video' ? 'video' : 'image',
      onStatus: config.onStatus,
    });
    const hours = (Date.now() - started) / 3_600_000;
    return {
      id: `pod-${pod.id}-${Date.now()}`,
      name: `${workflow.name.replace(/[^a-z0-9]+/gi, '_')}_${Date.now()}.${result.primaryKind === 'video' ? 'mp4' : 'png'}`,
      type: result.primaryKind === 'video' ? 'video' : 'image',
      url: result.primaryUrl,
      source: 'generated',
      generatedBy: `ComfyUI — ${workflow.name} (RunPod ${pod.id})`,
      ...(hours > 0 ? { duration: (Date.now() - started) / 1000 } : {}),
    };
  });

  status(`Pod ${pod.id} ready.`);
  return { podId: pod.id, baseUrl };
};

/** Terminates the pod and unregisters the executor. Safe to call multiple times. */
export const stopConfirmedPodSession = async (apiKey?: string): Promise<void> => {
  const session = activeSession;
  activeSession = null;
  registerPodWorkflowExecutor(null);
  if (!session) return;
  clearInterval(session.heartbeat);
  await terminatePod(session.podId, { apiKey });
};

export const estimatePodCostUsd = (startedAtMs: number, endedAtMs: number, hourlyUsd: number) =>
  Math.round(((Math.max(0, endedAtMs - startedAtMs) / 3_600_000) * hourlyUsd) * 10000) / 10000;
