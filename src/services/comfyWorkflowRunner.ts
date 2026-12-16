import type { MediaItem } from '../types';
import {
  applyWorkflowSettings,
  patchWorkflowPrompt,
  settingKey,
  type SavedComfyWorkflow,
} from './comfyWorkflow.ts';
import { submitComfyWorkflow } from './comfyUiService.ts';
import { generateImageWithRunPodComfyWorkflow } from './runpodImageService.ts';

export type ReferenceImageInput = { base64: string; mimeType: string; name?: string };

export type PodWorkflowExecutor = (
  workflow: SavedComfyWorkflow,
  patchedGraph: Record<string, unknown>,
  references: ReferenceImageInput[],
) => Promise<MediaItem>;

let podExecutor: PodWorkflowExecutor | null = null;

/** Registered by the user-confirmed RunPod session / Render Queue runner. */
export const registerPodWorkflowExecutor = (executor: PodWorkflowExecutor | null) => {
  podExecutor = executor;
};

export const prepareWorkflowGraph = (
  workflow: SavedComfyWorkflow,
  prompt: string,
  opts?: { negativePrompt?: string; overrides?: Record<string, unknown>; seed?: number },
): Record<string, unknown> => {
  const overrides: Record<string, unknown> = { ...(opts?.overrides || {}) };
  if (Number.isFinite(opts?.seed)) {
    for (const slot of workflow.review.slots.seeds) overrides[settingKey(slot.nodeId, slot.input)] = Math.round(opts.seed!);
  }
  const withSettings = applyWorkflowSettings(workflow.graph, workflow.settings, overrides);
  return patchWorkflowPrompt(withSettings, workflow.review, prompt, opts?.negativePrompt);
};

export const runSavedComfyWorkflow = async (
  workflow: SavedComfyWorkflow,
  prompt: string,
  opts?: {
    negativePrompt?: string;
    referenceImages?: ReferenceImageInput[];
    overrides?: Record<string, unknown>;
    seed?: number;
    existingLocalUrl?: string;
  },
): Promise<MediaItem> => {
  const references = opts?.referenceImages || [];
  const patchedGraph = prepareWorkflowGraph(workflow, prompt, opts);
  const preferredKind = workflow.kind === 'video' ? 'video' : 'image';

  if (workflow.target === 'existing-local') {
    const baseUrl = (workflow.endpointId || opts?.existingLocalUrl || 'http://127.0.0.1:8188').replace(/\/+$/, '');
    const result = await submitComfyWorkflow(baseUrl, patchedGraph, { preferredKind });
    return {
      id: `comfy-local-${Date.now()}`,
      name: `${workflow.name.replace(/[^a-z0-9]+/gi, '_')}_${Date.now()}.${result.primaryKind === 'video' ? 'mp4' : 'png'}`,
      type: result.primaryKind === 'video' ? 'video' : 'image',
      url: result.primaryUrl,
      source: 'generated',
      generatedBy: `ComfyUI — ${workflow.name}`,
      prompt,
    };
  }

  if (workflow.target === 'hosted-endpoint') {
    if (!workflow.endpointId?.trim()) throw new Error(`Workflow "${workflow.name}" needs a RunPod Serverless endpoint ID in Workflow Settings.`);
    const item = await generateImageWithRunPodComfyWorkflow(
      workflow.endpointId,
      patchedGraph,
      references.map((ref, index) => ({ name: ref.name || `reference_${index + 1}.png`, base64: ref.base64, mimeType: ref.mimeType })),
    );
    return { ...item, generatedBy: `ComfyUI — ${workflow.name}` };
  }

  if (!podExecutor) {
    throw new Error(`"${workflow.name}" runs on a RunPod pod. Click "Run on RunPod" and confirm the GPU + cost (or add it to the Render Queue) before running.`);
  }
  return podExecutor(workflow, patchedGraph, references);
};
