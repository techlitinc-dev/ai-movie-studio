import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildCreatePodBody,
  buildLeasePatchBody,
  buildPodBootstrapScript,
  cleanupStalePods,
  createPod,
  isPodStale,
  listPodCatalog,
  nextStopAt,
  parseDatacenterCatalog,
  terminatePod,
} from './runpodPodService.ts';

const NOW = Date.parse('2026-12-17T20:00:00.000Z');

test('nextStopAt and lease patch produce RFC 3339 timestamps 10 minutes out', () => {
  assert.equal(nextStopAt(NOW), '2026-12-17T20:10:00.000Z');
  assert.deepEqual(buildLeasePatchBody(NOW), { stopAt: '2026-12-17T20:10:00.000Z' });
});

test('buildCreatePodBody prefixes aims-, attaches network volume, and sets terminateOnExit', () => {
  const body = buildCreatePodBody({
    name: 'shot-50b',
    image: 'runpod/pytorch:2.4.0',
    gpuId: 'NVIDIA GeForce RTX 5090',
    dataCenterId: 'EU-RO-1',
    networkVolumeId: 'vol123',
    env: { HF_TOKEN: 'secret' },
    nowMs: NOW,
  });
  assert.equal(body.name, 'aims-shot-50b');
  assert.deepEqual(body.gpu, { id: 'NVIDIA GeForce RTX 5090', count: 1 });
  assert.deepEqual(body.dataCenterIds, ['EU-RO-1']);
  assert.equal(body.networkVolumeId, 'vol123');
  assert.equal(body.volumeMountPath, '/workspace');
  assert.equal(body.stopAt, '2026-12-17T20:10:00.000Z');
  assert.deepEqual(body.restarts, { policy: 'NEVER', terminateOnExit: true });
  assert.deepEqual(body.env, [{ key: 'HF_TOKEN', value: 'secret' }]);
});

test('parseDatacenterCatalog filters by region, selected GPUs, and excludes NONE stock', () => {
  const parsed = parseDatacenterCatalog({
    dataCenters: [
      { id: 'EU-RO-1', gpuAvailability: [
        { id: 'gpu-a', availability: 'NONE' },
        { id: 'gpu-b', availability: 'LOW' },
        { id: 'gpu-c', availability: 'HIGH' },
      ] },
      { id: 'US-TX-1', gpuAvailability: [{ id: 'gpu-b', availability: 'HIGH' }] },
    ],
  }, { gpuIds: ['gpu-a', 'gpu-b'], dataCenterId: 'EU-RO-1' });
  assert.equal(parsed.length, 1);
  assert.deepEqual(parsed[0].gpus.map((g) => g.id), ['gpu-b']);
});

test('isPodStale only targets aims- pods past their lease', () => {
  assert.equal(isPodStale({ name: 'other-pod' }, NOW), false);
  assert.equal(isPodStale({ name: 'aims-1', stopAt: '2026-12-17T19:59:00.000Z' }, NOW), true);
  assert.equal(isPodStale({ name: 'aims-1', stopAt: '2026-12-17T20:10:00.000Z' }, NOW), false);
  assert.equal(isPodStale({ name: 'aims-1', stopAt: null }, NOW), true);
});

test('createPod and terminatePod call REST v2 endpoints once with bearer auth', async () => {
  const calls: Array<{ url: string; method: string; auth?: string; body?: string }> = [];
  const fetchImpl = (async (url: unknown, init?: RequestInit) => {
    calls.push({
      url: String(url),
      method: init?.method || 'GET',
      auth: (init?.headers as Record<string, string>)?.Authorization,
      body: init?.body as string | undefined,
    });
    return new Response(JSON.stringify({ id: 'pod-1', name: 'aims-test' }), { status: 201 });
  }) as typeof fetch;

  const pod = await createPod({ name: 'test', image: 'img', gpuId: 'gpu' }, { apiKey: 'k', fetchImpl });
  assert.equal(pod.id, 'pod-1');
  await terminatePod('pod-1', { apiKey: 'k', fetchImpl });
  assert.equal(calls[0].url, 'https://api.runpod.io/v2/pods');
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].auth, 'Bearer k');
  assert.equal(calls[1].method, 'DELETE');
  assert.equal(calls[1].url, 'https://api.runpod.io/v2/pods/pod-1');
});

test('cleanupStalePods terminates only stale aims- pods when explicitly invoked', async () => {
  const deleted: string[] = [];
  const fetchImpl = (async (url: unknown, init?: RequestInit) => {
    if (!init?.method || init.method === 'GET') {
      return new Response(JSON.stringify([
        { id: 'p1', name: 'aims-old', stopAt: '2026-12-17T19:00:00.000Z' },
        { id: 'p2', name: 'aims-live', stopAt: '2026-12-17T20:10:00.000Z' },
        { id: 'p3', name: 'keep-me' },
      ]));
    }
    deleted.push(String(url));
    return new Response('', { status: 200 });
  }) as typeof fetch;
  const removed = await cleanupStalePods({ apiKey: 'k', nowMs: NOW, fetchImpl });
  assert.deepEqual(removed, ['p1']);
  assert.deepEqual(deleted, ['https://api.runpod.io/v2/pods/p1']);
});

test('listPodCatalog requests GPU_AVAILABILITY include', async () => {
  let requested = '';
  const fetchImpl = (async (url: unknown) => {
    requested = String(url);
    return new Response(JSON.stringify({ dataCenters: [] }));
  }) as typeof fetch;
  await listPodCatalog({ apiKey: 'k', fetchImpl });
  assert.equal(requested, 'https://api.runpod.io/v2/catalog/datacenters?include=GPU_AVAILABILITY');
});

test('buildPodBootstrapScript installs nodes, resumes model downloads, and starts watchdog + ComfyUI', () => {
  const script = buildPodBootstrapScript({
    customNodes: [{ repoUrl: 'https://github.com/Kosinkadink/ComfyUI-VideoHelperSuite', requirements: ['requirements.txt'] }],
    models: [{ relativePath: 'diffusion_models/singularity.safetensors', url: 'https://huggingface.co/org/repo/resolve/main/m.safetensors', expectedSize: 1234, auth: 'hf' }],
    extraPipPackages: ['hf_transfer'],
  });
  assert.match(script, /git clone 'https:\/\/github.com\/Kosinkadink\/ComfyUI-VideoHelperSuite'/);
  assert.match(script, /curl -fL -C -/);
  assert.match(script, /mv "\$DEST.part" "\$DEST"/);
  assert.match(script, /stat -c%s/);
  assert.match(script, /heartbeat-\$\{RUNPOD_POD_ID:-pod\}/);
  assert.match(script, /exec python main.py --listen 0.0.0.0 --port 8188/);
});
