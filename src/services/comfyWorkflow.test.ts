import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyWorkflowSettings,
  extractWorkflowSettings,
  hashWorkflow,
  listWorkflowWidgets,
  parseComfyWorkflow,
  patchWorkflowPrompt,
  reviewComfyWorkflow,
  toReactFlowElements,
} from './comfyWorkflow.ts';
import {
  deleteComfyWorkflow,
  listComfyWorkflows,
  parseComfyModelId,
  saveComfyWorkflow,
  toComfyModelId,
  toComfyModelOption,
} from './comfyWorkflowStore.ts';

const API_WORKFLOW = {
  '1': { class_type: 'UNETLoader', inputs: { unet_name: 'singularity.safetensors', weight_dtype: 'default' } },
  '2': { class_type: 'CLIPLoader', inputs: { clip_name: 'qwen3vl_32b.safetensors', type: 'minimax_h3' } },
  '3': { class_type: 'LoraLoaderModelOnly', inputs: { model: ['1', 0], lora_name: 'viktor.safetensors', strength_model: 0.8 } },
  '4': { class_type: 'MiniMaxH3TextEncode', inputs: { clip: ['2', 0], prompt: 'old prompt', width: 1344, height: 768, length: 243 } },
  '5': { class_type: 'RandomNoise', inputs: { noise_seed: 42 } },
  '6': { class_type: 'SaveVideo', inputs: { video: ['4', 0], filename_prefix: 'shot_50b' } },
};

test('parses API workflows and preserves links', () => {
  const { api } = parseComfyWorkflow(JSON.stringify(API_WORKFLOW));
  assert.equal(Object.keys(api).length, 6);
  assert.deepEqual(api['3'].inputs.model, ['1', 0]);
  assert.equal(api['4'].class_type, 'MiniMaxH3TextEncode');
});

test('converts UI-format workflows with links and layout into API format', () => {
  const ui = {
    nodes: [
      { id: 1, type: 'CLIPTextEncode', pos: [100, 50], widgets_values: ['a red car'], inputs: [{ name: 'clip', link: 1 }], properties: { 'Node name for S&R': 'CLIPTextEncode' } },
      { id: 2, type: 'SaveImage', pos: [400, 50], widgets_values: ['out'], inputs: [{ name: 'images', link: 2 }] },
    ],
    links: [[1, 9, 0, 1, 0, 'CLIP'], [2, 1, 0, 2, 0, 'IMAGE']],
  };
  const { api, uiLayout } = parseComfyWorkflow(ui);
  assert.equal(api['1'].inputs.text, 'a red car');
  assert.deepEqual(api['1'].inputs.clip, ['9', 0]);
  assert.deepEqual(api['2'].inputs.images, ['1', 0]);
  assert.deepEqual(uiLayout?.['2'], { x: 400, y: 50 });
});

test('review extracts prompt/seed/frames/lora slots, model requirements, and warnings', () => {
  const { api } = parseComfyWorkflow(API_WORKFLOW);
  const review = reviewComfyWorkflow(api, ['diffusion_models/singularity.safetensors']);
  assert.equal(review.kind, 'video');
  assert.equal(review.slots.prompt?.nodeId, '4');
  assert.equal(review.slots.frames?.input, 'length');
  assert.equal(review.slots.seeds[0].input, 'noise_seed');
  assert.equal(review.slots.loras[0].nodeId, '3');
  assert.equal(review.models.length, 3);
  assert.deepEqual(review.missingModels.map((m) => m.fileName).sort(), ['qwen3vl_32b.safetensors', 'viktor.safetensors']);
  assert.equal(review.warnings.some((w) => /2 model file/.test(w)), true);
});

test('applyWorkflowSettings patches widget values without touching links or class types', () => {
  const { api } = parseComfyWorkflow(API_WORKFLOW);
  const settings = extractWorkflowSettings(api);
  const patched = applyWorkflowSettings(api, settings, { '4.length': 362, '3.strength_model': 0.6 });
  assert.equal(patched['4'].inputs.length, 362);
  assert.equal(patched['3'].inputs.strength_model, 0.6);
  assert.deepEqual(patched['3'].inputs.model, ['1', 0]);
  assert.equal(api['4'].inputs.length, 243, 'original graph must stay untouched');
});

test('patchWorkflowPrompt replaces only the prompt slot', () => {
  const { api } = parseComfyWorkflow(API_WORKFLOW);
  const review = reviewComfyWorkflow(api);
  const patched = patchWorkflowPrompt(api, review, 'CINEDANCE block prompt');
  assert.equal(patched['4'].inputs.prompt, 'CINEDANCE block prompt');
  assert.equal(patched['4'].inputs.width, 1344);
});

test('toReactFlowElements builds layered nodes and edges', () => {
  const { api } = parseComfyWorkflow(API_WORKFLOW);
  const { nodes, edges } = toReactFlowElements(api);
  assert.equal(nodes.length, 6);
  assert.equal(edges.length, 3);
  const saveNode = nodes.find((n) => n.id === '6');
  assert.equal(saveNode?.data.isOutput, true);
  assert.ok((saveNode?.position.x || 0) > (nodes.find((n) => n.id === '1')?.position.x || 0));
});

test('exposed widget listing filters to manifest slots', () => {
  const { api } = parseComfyWorkflow(API_WORKFLOW);
  const review = reviewComfyWorkflow(api);
  const widgets = listWorkflowWidgets(api, { exposedOnly: true, manifest: review.slots });
  assert.ok(widgets.some((w) => w.key === '4.prompt'));
  assert.ok(!widgets.some((w) => w.key === '1.weight_dtype'));
});

test('workflow store saves multiple workflows, filters by kind, and formats dropdown options', () => {
  const { api } = parseComfyWorkflow(API_WORKFLOW);
  const base = {
    graph: api,
    graphHash: hashWorkflow(api),
    review: reviewComfyWorkflow(api),
    settings: extractWorkflowSettings(api),
    target: 'runpod-pod' as const,
    createdAt: 1,
    updatedAt: 1,
  };
  saveComfyWorkflow({ ...base, id: 'wf-video', name: 'MiniMax H3 Singularity R2V', kind: 'video' });
  saveComfyWorkflow({ ...base, id: 'wf-image', name: 'Flux Sheet', kind: 'image' });
  assert.equal(listComfyWorkflows().length, 2);
  assert.deepEqual(listComfyWorkflows('video').map((w) => w.id), ['wf-video']);
  const option = toComfyModelOption(base ? { ...base, id: 'wf-video', name: 'MiniMax H3 Singularity R2V', kind: 'video' } : base);
  assert.equal(option.id, 'comfyui:wf-video');
  assert.equal(option.label, 'ComfyUI — MiniMax H3 Singularity R2V');
  assert.equal(parseComfyModelId(toComfyModelId('wf-video')), 'wf-video');
  assert.equal(parseComfyModelId('gpt-image-2-fal'), null);
  deleteComfyWorkflow('wf-video');
  deleteComfyWorkflow('wf-image');
  assert.equal(listComfyWorkflows().length, 0);
});
