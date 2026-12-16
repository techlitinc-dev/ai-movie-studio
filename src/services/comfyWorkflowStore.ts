import type { ComfyWorkflowKind, SavedComfyWorkflow } from './comfyWorkflow.ts';

export const COMFY_WORKFLOWS_STORAGE_KEY = 'aims_comfy_workflows_v1';
export const COMFY_MODEL_PREFIX = 'comfyui:';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

const memoryFallback = new Map<string, string>();
const listeners = new Set<() => void>();

const getStorage = (): StorageLike => {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch { /* unavailable */ }
  return {
    getItem: (key: string) => memoryFallback.get(key) ?? null,
    setItem: (key: string, value: string) => { memoryFallback.set(key, value); },
  };
};

const readAll = (): SavedComfyWorkflow[] => {
  try {
    const parsed = JSON.parse(getStorage().getItem(COMFY_WORKFLOWS_STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((w) => w && typeof w.id === 'string' && w.graph) : [];
  } catch {
    return [];
  }
};

const writeAll = (workflows: SavedComfyWorkflow[]) => {
  getStorage().setItem(COMFY_WORKFLOWS_STORAGE_KEY, JSON.stringify(workflows));
  listeners.forEach((listener) => {
    try { listener(); } catch { /* listener error */ }
  });
};

export const listComfyWorkflows = (kind?: ComfyWorkflowKind): SavedComfyWorkflow[] => {
  const all = readAll().sort((a, b) => a.name.localeCompare(b.name));
  if (!kind) return all;
  return all.filter((w) => w.kind === kind || w.kind === 'both');
};

export const getComfyWorkflow = (id: string): SavedComfyWorkflow | null =>
  readAll().find((w) => w.id === id) || null;

export const saveComfyWorkflow = (workflow: SavedComfyWorkflow): SavedComfyWorkflow => {
  const all = readAll();
  const index = all.findIndex((w) => w.id === workflow.id);
  const next = index >= 0 ? all.map((w) => (w.id === workflow.id ? workflow : w)) : [...all, workflow];
  writeAll(next);
  return workflow;
};

export const deleteComfyWorkflow = (id: string): void => {
  writeAll(readAll().filter((w) => w.id !== id));
};

export const subscribeComfyWorkflows = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const toComfyModelId = (workflowId: string) => `${COMFY_MODEL_PREFIX}${workflowId}`;

export const parseComfyModelId = (modelId: string | null | undefined): string | null =>
  modelId && modelId.startsWith(COMFY_MODEL_PREFIX) ? modelId.slice(COMFY_MODEL_PREFIX.length) : null;

export const toComfyModelOption = (workflow: SavedComfyWorkflow) => ({
  id: toComfyModelId(workflow.id),
  label: `ComfyUI — ${workflow.name}`,
  provider: 'ComfyUI',
  goodFor: workflow.target === 'runpod-pod'
    ? `Runs on a RunPod pod after cost confirmation (${workflow.review.nodeCount} nodes)`
    : workflow.target === 'hosted-endpoint'
      ? `Runs on hosted ComfyUI endpoint${workflow.endpointId ? ` ${workflow.endpointId}` : ''}`
      : 'Runs on your existing local ComfyUI server',
});
