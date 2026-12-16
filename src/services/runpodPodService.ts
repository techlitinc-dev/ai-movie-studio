import { getRunPodApiKey } from './runpodImageService.ts';

export const RUNPOD_REST_V2_BASE = 'https://api.runpod.io/v2';
export const DEFAULT_POD_LEASE_MS = 10 * 60 * 1000;
export const DEFAULT_POD_NAME_PREFIX = 'aims-';
export const COMFYUI_POD_PORT = '8188/http';
export const NETWORK_VOLUME_MOUNT = '/workspace';

export type RunPodGpuAvailability = 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH';

export type RunPodCatalogGpu = {
  id: string;
  availability: RunPodGpuAvailability;
  pricePerHr?: number;
};

export type RunPodCatalogDataCenter = {
  id: string;
  name?: string;
  region?: string;
  gpus: RunPodCatalogGpu[];
};

export type CreatePodInput = {
  name: string;
  image: string;
  gpuId: string;
  gpuCount?: number;
  dataCenterId?: string;
  networkVolumeId?: string;
  containerDiskGb?: number;
  ports?: string;
  env?: Record<string, string>;
  args?: string;
  leaseMs?: number;
  nowMs?: number;
};

export type RunPodPod = {
  id: string;
  name?: string;
  desiredStatus?: string;
  status?: string;
  stopAt?: string | null;
  dataCenterId?: string;
  gpu?: { id?: string };
};

export type ModelDownloadSpec = {
  relativePath: string;
  url: string;
  expectedSize?: number;
  auth?: 'hf' | 'civitai' | 'none';
};

export type CustomNodeSpec = {
  repoUrl: string;
  commit?: string;
  requirements?: string[];
};

export type PodBootstrapSpec = {
  customNodes?: CustomNodeSpec[];
  models?: ModelDownloadSpec[];
  enableWatchdog?: boolean;
  leaseSeconds?: number;
  extraPipPackages?: string[];
};

type FetchLike = typeof fetch;

const headers = (apiKey: string) => ({
  Authorization: `Bearer ${apiKey.trim()}`,
  'Content-Type': 'application/json',
});

const readError = async (response: Response) => {
  const text = await response.text().catch(() => '');
  try {
    const json = JSON.parse(text) as { detail?: string; message?: string; error?: string; errors?: unknown };
    return json.detail || json.message || json.error || (json.errors ? JSON.stringify(json.errors) : text) || response.statusText;
  } catch {
    return text || response.statusText;
  }
};

const requireKey = (apiKey?: string) => {
  const key = (apiKey ?? getRunPodApiKey()).trim();
  if (!key) throw new Error('Add your RunPod API key in Settings before connecting to RunPod.');
  return key;
};

export const nextStopAt = (nowMs = Date.now(), leaseMs = DEFAULT_POD_LEASE_MS) =>
  new Date(nowMs + leaseMs).toISOString();

export const buildCreatePodBody = (input: CreatePodInput) => ({
  name: input.name.startsWith(DEFAULT_POD_NAME_PREFIX) ? input.name : `${DEFAULT_POD_NAME_PREFIX}${input.name}`,
  image: input.image,
  gpu: { id: input.gpuId, count: Math.max(1, Math.round(input.gpuCount || 1)) },
  ...(input.dataCenterId ? { dataCenterIds: [input.dataCenterId] } : {}),
  ...(input.networkVolumeId ? { networkVolumeId: input.networkVolumeId, volumeMountPath: NETWORK_VOLUME_MOUNT } : {}),
  disk: Math.max(10, Math.round(input.containerDiskGb || 40)),
  ports: input.ports || COMFYUI_POD_PORT,
  ...(input.args ? { args: input.args } : {}),
  env: Object.entries(input.env || {}).map(([key, value]) => ({ key, value })),
  stopAt: nextStopAt(input.nowMs ?? Date.now(), input.leaseMs ?? DEFAULT_POD_LEASE_MS),
  restarts: { policy: 'NEVER', terminateOnExit: true },
});

export const buildLeasePatchBody = (nowMs = Date.now(), leaseMs = DEFAULT_POD_LEASE_MS) => ({
  stopAt: nextStopAt(nowMs, leaseMs),
});

export const isPodStale = (pod: Pick<RunPodPod, 'stopAt' | 'name'>, nowMs = Date.now(), maxAgeMs = DEFAULT_POD_LEASE_MS) => {
  if (!pod.name?.startsWith(DEFAULT_POD_NAME_PREFIX)) return false;
  if (!pod.stopAt) return true;
  const stopMs = Date.parse(pod.stopAt);
  if (!Number.isFinite(stopMs)) return true;
  return stopMs <= nowMs + (maxAgeMs - DEFAULT_POD_LEASE_MS);
};

export const parseDatacenterCatalog = (
  payload: unknown,
  opts?: { gpuIds?: string[]; dataCenterId?: string },
): RunPodCatalogDataCenter[] => {
  const allowed = opts?.gpuIds?.length ? new Set(opts.gpuIds) : null;
  const rank: Record<string, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  const list = (payload as { dataCenters?: Array<Record<string, unknown>> })?.dataCenters || [];
  return list
    .filter((dc) => !opts?.dataCenterId || dc.id === opts.dataCenterId)
    .map((dc) => {
      const rawGpus = (dc.gpuAvailability as Array<Record<string, unknown>>) || [];
      const gpus = rawGpus
        .filter((g) => typeof g.id === 'string' && g.availability !== 'NONE' && (!allowed || allowed.has(g.id)))
        .map((g) => ({
          id: String(g.id),
          availability: String(g.availability || 'LOW').toUpperCase() as RunPodGpuAvailability,
          ...(typeof g.pricePerHr === 'number' ? { pricePerHr: g.pricePerHr } : {}),
        }))
        .sort((a, b) => (rank[a.availability] ?? 3) - (rank[b.availability] ?? 3));
      return { id: String(dc.id), name: dc.name as string | undefined, region: dc.region as string | undefined, gpus };
    })
    .filter((dc) => dc.gpus.length > 0);
};

export const listPodCatalog = async (
  opts?: { gpuIds?: string[]; dataCenterId?: string; apiKey?: string; fetchImpl?: FetchLike },
): Promise<RunPodCatalogDataCenter[]> => {
  const key = requireKey(opts?.apiKey);
  const f = opts?.fetchImpl || fetch;
  const res = await f(`${RUNPOD_REST_V2_BASE}/catalog/datacenters?include=GPU_AVAILABILITY`, { headers: headers(key) });
  if (!res.ok) throw new Error(`RunPod catalog failed (${res.status}): ${await readError(res)}`);
  return parseDatacenterCatalog(await res.json(), opts);
};

/** Creates a pod. Only call after an explicit user confirmation; never retried automatically. */
export const createPod = async (input: CreatePodInput, opts?: { apiKey?: string; fetchImpl?: FetchLike }): Promise<RunPodPod> => {
  const key = requireKey(opts?.apiKey);
  const f = opts?.fetchImpl || fetch;
  const res = await f(`${RUNPOD_REST_V2_BASE}/pods`, {
    method: 'POST',
    headers: headers(key),
    body: JSON.stringify(buildCreatePodBody(input)),
  });
  if (!res.ok) throw new Error(`RunPod create pod failed (${res.status}): ${await readError(res)}`);
  return res.json() as Promise<RunPodPod>;
};

export const extendPodLease = async (
  podId: string,
  opts?: { apiKey?: string; nowMs?: number; leaseMs?: number; fetchImpl?: FetchLike },
): Promise<void> => {
  const key = requireKey(opts?.apiKey);
  const f = opts?.fetchImpl || fetch;
  const res = await f(`${RUNPOD_REST_V2_BASE}/pods/${encodeURIComponent(podId)}`, {
    method: 'PATCH',
    headers: headers(key),
    body: JSON.stringify(buildLeasePatchBody(opts?.nowMs ?? Date.now(), opts?.leaseMs ?? DEFAULT_POD_LEASE_MS)),
  });
  if (!res.ok) throw new Error(`RunPod lease update failed (${res.status}): ${await readError(res)}`);
};

export const terminatePod = async (podId: string, opts?: { apiKey?: string; fetchImpl?: FetchLike }): Promise<void> => {
  const key = requireKey(opts?.apiKey);
  const f = opts?.fetchImpl || fetch;
  const res = await f(`${RUNPOD_REST_V2_BASE}/pods/${encodeURIComponent(podId)}`, {
    method: 'DELETE',
    headers: headers(key),
  });
  if (!res.ok && res.status !== 404) throw new Error(`RunPod terminate failed (${res.status}): ${await readError(res)}`);
};

export const listPods = async (opts?: { apiKey?: string; fetchImpl?: FetchLike }): Promise<RunPodPod[]> => {
  const key = requireKey(opts?.apiKey);
  const f = opts?.fetchImpl || fetch;
  const res = await f(`${RUNPOD_REST_V2_BASE}/pods`, { headers: headers(key) });
  if (!res.ok) throw new Error(`RunPod list pods failed (${res.status}): ${await readError(res)}`);
  const body = await res.json();
  return Array.isArray(body) ? body : ((body as { pods?: RunPodPod[]; data?: RunPodPod[] }).pods || (body as { data?: RunPodPod[] }).data || []);
};

/** Explicit user-action cleanup of stale aims-* pods. Never call automatically on app startup. */
export const cleanupStalePods = async (
  opts?: { apiKey?: string; nowMs?: number; fetchImpl?: FetchLike },
): Promise<string[]> => {
  const pods = await listPods(opts);
  const now = opts?.nowMs ?? Date.now();
  const stale = pods.filter((pod) => isPodStale(pod, now));
  for (const pod of stale) await terminatePod(pod.id, opts);
  return stale.map((pod) => pod.id);
};

const shellQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;

/**
 * Bash entrypoint for a ComfyUI pod: installs custom nodes, downloads missing models
 * resumably onto the network volume, starts the 10-minute self-delete watchdog, and
 * launches ComfyUI on 0.0.0.0:8188.
 */
export const buildPodBootstrapScript = (spec: PodBootstrapSpec): string => {
  const lines = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    'MODELS_ROOT="${COMFY_MODELS_ROOT:-/workspace/ComfyUI/models}"',
    'CUSTOM_NODES_ROOT="${COMFY_CUSTOM_NODES_ROOT:-/workspace/ComfyUI/custom_nodes}"',
    'mkdir -p "$MODELS_ROOT" "$CUSTOM_NODES_ROOT" /workspace/.aims /workspace/inputs /workspace/outputs',
  ];

  for (const pkg of spec.extraPipPackages || []) {
    lines.push(`python -m pip install --no-cache-dir ${shellQuote(pkg)}`);
  }

  for (const node of spec.customNodes || []) {
    const dirName = node.repoUrl.replace(/\.git$/, '').split('/').pop() || 'custom-node';
    const target = `"$CUSTOM_NODES_ROOT/${dirName}"`;
    lines.push(`if [ ! -d ${target}/.git ]; then git clone ${shellQuote(node.repoUrl)} ${target}; fi`);
    if (node.commit) lines.push(`git -C ${target} checkout ${shellQuote(node.commit)}`);
    if (node.requirements?.length) {
      for (const req of node.requirements) lines.push(`[ -f ${target}/${req} ] && python -m pip install --no-cache-dir -r ${target}/${req} || true`);
    }
  }

  const downloads = (spec.models || []).map((model) => {
    const authHeader = model.auth === 'hf'
      ? '${HF_TOKEN:+-H "Authorization: Bearer $HF_TOKEN"}'
      : model.auth === 'civitai'
        ? '${CIVITAI_API_KEY:+-H "Authorization: Bearer $CIVITAI_API_KEY"}'
        : '';
    const sizeCheck = model.expectedSize
      ? `ACTUAL=$(stat -c%s "$DEST" 2>/dev/null || echo 0); [ "$ACTUAL" = "${model.expectedSize}" ] || { echo "Size mismatch for $DEST"; exit 1; }`
      : '';
    return [
      `DEST="$MODELS_ROOT/${model.relativePath}"`,
      'mkdir -p "$(dirname "$DEST")"',
      `if [ ! -f "$DEST" ]; then curl -fL -C - --retry 5 --retry-delay 3 ${authHeader} -o "$DEST.part" ${shellQuote(model.url)} && mv "$DEST.part" "$DEST"; fi`,
      sizeCheck,
    ].filter(Boolean).join('\n');
  });

  if (downloads.length) {
    lines.push(`(\n${downloads.join('\n')}\n)`);
  }

  if (spec.enableWatchdog !== false) {
    const leaseSec = Math.max(60, Math.round(spec.leaseSeconds || DEFAULT_POD_LEASE_MS / 1000));
    lines.push([
      '(',
      '  while true; do',
      '    sleep 30',
      '    HB="/workspace/.aims/heartbeat-${RUNPOD_POD_ID:-pod}"',
      '    NOW=$(date +%s)',
      '    LAST=$(cat "$HB" 2>/dev/null || echo 0)',
      `    if [ "$((NOW - LAST))" -gt ${leaseSec} ] && [ -n "\${AIMS_REAPER_KEY:-}" ] && [ -n "\${RUNPOD_POD_ID:-}" ]; then`,
      `      curl -s -X DELETE -H "Authorization: Bearer $AIMS_REAPER_KEY" "${RUNPOD_REST_V2_BASE}/pods/$RUNPOD_POD_ID" || true`,
      '      break',
      '    fi',
      '  done',
      ') &',
    ].join('\n'));
  }

  lines.push('cd /workspace/ComfyUI');
  lines.push('exec python main.py --listen 0.0.0.0 --port 8188');
  return lines.join('\n');
};
