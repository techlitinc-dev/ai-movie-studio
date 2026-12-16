export type ComfyWorkflowKind = 'image' | 'video' | 'both';
export type ComfyRenderTarget = 'runpod-pod' | 'hosted-endpoint' | 'existing-local';

export type ComfyApiNode = {
  class_type: string;
  inputs: Record<string, unknown>;
  _meta?: { title?: string };
};

export type ComfyApiWorkflow = Record<string, ComfyApiNode>;

export type ModelFolder = 'diffusion_models' | 'checkpoints' | 'text_encoders' | 'vae' | 'loras' | 'upscale_models';

export type WorkflowModelRequirement = {
  nodeId: string;
  classType: string;
  inputName: string;
  fileName: string;
  folder: ModelFolder;
};

export type NodeSlot = { nodeId: string; input: string };

export type WorkflowSlotMap = {
  prompt?: NodeSlot;
  negativePrompt?: NodeSlot;
  seeds: NodeSlot[];
  steps?: NodeSlot;
  cfg?: NodeSlot;
  width?: NodeSlot;
  height?: NodeSlot;
  frames?: NodeSlot;
  fps?: NodeSlot;
  loras: Array<{ nodeId: string; nameInput: string; strengthInput?: string }>;
  images: NodeSlot[];
  videos: NodeSlot[];
  audios: NodeSlot[];
  outputs: Array<{ nodeId: string; classType: string }>;
};

export type WorkflowReview = {
  kind: ComfyWorkflowKind;
  nodeCount: number;
  classTypes: string[];
  customNodeClassTypes: string[];
  models: WorkflowModelRequirement[];
  missingModels: WorkflowModelRequirement[];
  slots: WorkflowSlotMap;
  warnings: string[];
};

export type SavedComfyWorkflow = {
  id: string;
  name: string;
  kind: ComfyWorkflowKind;
  graph: ComfyApiWorkflow;
  graphHash: string;
  uiLayout?: Record<string, { x: number; y: number }>;
  review: WorkflowReview;
  settings: Record<string, unknown>;
  target: ComfyRenderTarget;
  endpointId?: string;
  autoEligible?: boolean;
  createdAt: number;
  updatedAt: number;
};

export type WorkflowWidget = {
  key: string;
  nodeId: string;
  nodeTitle: string;
  classType: string;
  inputName: string;
  value: unknown;
  kind: 'text' | 'number' | 'boolean' | 'model' | 'seed' | 'other';
  editable: boolean;
};

export type GraphNodeView = {
  id: string;
  type: 'comfyNode';
  position: { x: number; y: number };
  data: { label: string; classType: string; summary: string; isOutput: boolean };
};

export type GraphEdgeView = {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
};

const MODEL_INPUT_FOLDERS: Record<string, ModelFolder> = {
  unet_name: 'diffusion_models',
  ckpt_name: 'checkpoints',
  clip_name: 'text_encoders',
  clip_name1: 'text_encoders',
  clip_name2: 'text_encoders',
  vae_name: 'vae',
  lora_name: 'loras',
  model_name: 'upscale_models',
};

const VIDEO_CLASS_PATTERN = /minimaxh3|savevideo|videohelpersuite|vhs_|loadvideo|wanvideo|ltxv|animatediff|createvideo|saveanimated/i;
const IMAGE_CLASS_PATTERN = /saveimage|previewimage|stablediffusion|flux|qwenimage|sdxl/i;
const OUTPUT_CLASS_PATTERN = /^(SaveImage|PreviewImage|SaveVideo|VHS_VideoCombine|SaveAudio|PreviewAudio)$/i;

const WIDGET_INPUT_NAMES: Record<string, string[]> = {
  CLIPTextEncode: ['text'],
  UNETLoader: ['unet_name', 'weight_dtype'],
  CheckpointLoaderSimple: ['ckpt_name'],
  CLIPLoader: ['clip_name', 'type', 'device'],
  DualCLIPLoader: ['clip_name1', 'clip_name2', 'type'],
  VAELoader: ['vae_name'],
  LoraLoader: ['lora_name', 'strength_model', 'strength_clip'],
  LoraLoaderModelOnly: ['lora_name', 'strength_model'],
  KSampler: ['seed', 'steps', 'cfg', 'sampler_name', 'scheduler', 'denoise'],
  KSamplerAdvanced: ['add_noise', 'noise_seed', 'steps', 'cfg', 'sampler_name', 'scheduler', 'start_at_step', 'end_at_step', 'return_with_leftover_noise'],
  RandomNoise: ['noise_seed'],
  BasicScheduler: ['scheduler', 'steps', 'denoise'],
  EmptyLatentImage: ['width', 'height', 'batch_size'],
  EmptySD3LatentImage: ['width', 'height', 'batch_size'],
  LoadImage: ['image'],
  LoadVideo: ['video'],
  LoadAudio: ['audio'],
  SaveImage: ['filename_prefix'],
  SaveVideo: ['filename_prefix', 'format', 'codec'],
  VHS_VideoCombine: ['frame_rate', 'filename_prefix', 'format'],
  MiniMaxH3TextEncode: ['prompt', 'width', 'height', 'length'],
};

const isLink = (value: unknown): value is [string | number, number] =>
  Array.isArray(value) && value.length === 2 && (typeof value[0] === 'string' || typeof value[0] === 'number') && typeof value[1] === 'number';

const isApiWorkflow = (value: unknown): value is ComfyApiWorkflow => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.entries(value as Record<string, unknown>);
  return entries.length > 0 && entries.every(([, node]) => Boolean(node) && typeof node === 'object' && typeof (node as ComfyApiNode).class_type === 'string');
};

const slotNameForLink = (node: Record<string, unknown>, inputIndex: number): string => {
  const inputs = node.inputs as Array<{ name?: string }> | undefined;
  return inputs?.[inputIndex]?.name || `input_${inputIndex}`;
};

export const parseComfyWorkflow = (raw: string | object): { api: ComfyApiWorkflow; uiLayout?: Record<string, { x: number; y: number }> } => {
  const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!parsed || typeof parsed !== 'object') throw new Error('Workflow file is empty or not valid JSON.');

  const candidate = (parsed as { prompt?: unknown }).prompt && isApiWorkflow((parsed as { prompt?: unknown }).prompt)
    ? (parsed as { prompt: ComfyApiWorkflow }).prompt
    : parsed;

  if (isApiWorkflow(candidate)) {
    const api: ComfyApiWorkflow = {};
    for (const [id, node] of Object.entries(candidate)) {
      api[String(id)] = { class_type: node.class_type, inputs: { ...(node.inputs || {}) }, ...((node._meta) ? { _meta: node._meta } : {}) };
    }
    return { api };
  }

  const uiNodes = (parsed as { nodes?: Array<Record<string, unknown>> }).nodes;
  const uiLinks = ((parsed as { links?: Array<[number, number, number, number, number, unknown]> }).links) || [];
  if (!Array.isArray(uiNodes) || uiNodes.length === 0) {
    throw new Error('Unrecognized ComfyUI workflow. Export it from ComfyUI using "Workflow → Export (API)" or standard UI JSON.');
  }

  const api: ComfyApiWorkflow = {};
  const uiLayout: Record<string, { x: number; y: number }> = {};
  const linkById = new Map<number, [number, number, number, number]>();
  for (const link of uiLinks) {
    if (Array.isArray(link) && link.length >= 5) linkById.set(link[0], [link[1], link[2], link[3], link[4]]);
  }

  for (const node of uiNodes) {
    const id = String(node.id);
    const classType = String(node.type || '');
    if (!classType) continue;
    const inputs: Record<string, unknown> = {};
    const widgetNames = WIDGET_INPUT_NAMES[classType] || [];
    const widgetValues = Array.isArray(node.widgets_values) ? node.widgets_values : [];
    widgetValues.forEach((value, index) => {
      const name = widgetNames[index] || `widget_${index}`;
      if (!(name in inputs)) inputs[name] = value;
    });

    const nodeInputs = Array.isArray(node.inputs) ? node.inputs : [];
    nodeInputs.forEach((input, index) => {
      const linkId = (input as { link?: number | null })?.link;
      if (linkId == null) return;
      const link = linkById.get(linkId);
      if (!link) return;
      const name = (input as { name?: string }).name || slotNameForLink(node, index);
      inputs[name] = [String(link[0]), link[1]];
    });

    const properties = (node.properties as Record<string, unknown>) || {};
    const title = (node.title as string) || (properties['Node name for S&R'] as string) || classType;
    api[id] = { class_type: classType, inputs, _meta: { title } };

    const pos = Array.isArray(node.pos) ? node.pos : [0, 0];
    uiLayout[id] = { x: Number(pos[0]) || 0, y: Number(pos[1]) || 0 };
  }

  return { api, uiLayout };
};

export const hashWorkflow = (api: ComfyApiWorkflow): string => {
  const canonical = JSON.stringify(Object.keys(api).sort().map((id) => [id, api[id].class_type, api[id].inputs]));
  let hash = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i += 1) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
};

const nodeTitle = (node: ComfyApiNode) => node._meta?.title || node.class_type;

const isWidgetValue = (value: unknown) => !isLink(value) && (value === null || ['string', 'number', 'boolean'].includes(typeof value));

export const reviewComfyWorkflow = (api: ComfyApiWorkflow, availableModels?: Iterable<string>): WorkflowReview => {
  const available = availableModels ? new Set(Array.from(availableModels, (m) => m.replace(/\\/g, '/'))) : null;
  const classTypes = new Set<string>();
  const models: WorkflowModelRequirement[] = [];
  const warnings: string[] = [];
  const slots: WorkflowSlotMap = { seeds: [], loras: [], images: [], videos: [], audios: [], outputs: [] };
  let videoScore = 0;
  let imageScore = 0;

  for (const [nodeId, node] of Object.entries(api)) {
    const { class_type: classType, inputs } = node;
    classTypes.add(classType);
    if (VIDEO_CLASS_PATTERN.test(classType)) videoScore += 1;
    if (IMAGE_CLASS_PATTERN.test(classType)) imageScore += 1;
    if (OUTPUT_CLASS_PATTERN.test(classType)) {
      slots.outputs.push({ nodeId, classType });
      if (/video|vhs/i.test(classType)) videoScore += 2;
      if (/image/i.test(classType)) imageScore += 1;
    }

    if (/TextEncode/i.test(classType)) {
      const textKey = ['text', 'prompt'].find((k) => typeof inputs[k] === 'string');
      if (textKey) {
        const isNegative = /negative/i.test(nodeTitle(node)) || slots.prompt !== undefined;
        if (!isNegative && !slots.prompt) slots.prompt = { nodeId, input: textKey };
        else if (!slots.negativePrompt) slots.negativePrompt = { nodeId, input: textKey };
      }
    }
    if (/RandomNoise/i.test(classType) && typeof inputs.noise_seed === 'number') slots.seeds.push({ nodeId, input: 'noise_seed' });
    if (/KSampler/i.test(classType)) {
      if (typeof inputs.seed === 'number') slots.seeds.push({ nodeId, input: 'seed' });
      if (typeof inputs.noise_seed === 'number') slots.seeds.push({ nodeId, input: 'noise_seed' });
      if (!slots.steps && typeof inputs.steps === 'number') slots.steps = { nodeId, input: 'steps' };
      if (!slots.cfg && typeof inputs.cfg === 'number') slots.cfg = { nodeId, input: 'cfg' };
    }
    if (/BasicScheduler/i.test(classType) && !slots.steps && typeof inputs.steps === 'number') slots.steps = { nodeId, input: 'steps' };
    if (/LatentImage/i.test(classType)) {
      if (!slots.width && typeof inputs.width === 'number') slots.width = { nodeId, input: 'width' };
      if (!slots.height && typeof inputs.height === 'number') slots.height = { nodeId, input: 'height' };
      if (!slots.frames && typeof inputs.length === 'number') slots.frames = { nodeId, input: 'length' };
    }
    if (typeof inputs.length === 'number' && /minimaxh3/i.test(classType) && !slots.frames) slots.frames = { nodeId, input: 'length' };
    if (typeof inputs.frame_rate === 'number' && !slots.fps) slots.fps = { nodeId, input: 'frame_rate' };
    if (/LoraLoader/i.test(classType)) {
      slots.loras.push({
        nodeId,
        nameInput: 'lora_name',
        ...(typeof inputs.strength_model === 'number' ? { strengthInput: 'strength_model' } : {}),
      });
    }
    if (/LoadImage/i.test(classType) && typeof inputs.image === 'string') slots.images.push({ nodeId, input: 'image' });
    if (/LoadVideo/i.test(classType) && typeof inputs.video === 'string') slots.videos.push({ nodeId, input: 'video' });
    if (/LoadAudio/i.test(classType) && typeof inputs.audio === 'string') slots.audios.push({ nodeId, input: 'audio' });

    for (const [inputName, folder] of Object.entries(MODEL_INPUT_FOLDERS)) {
      const value = inputs[inputName];
      if (typeof value === 'string' && value.trim() && !isLink(value)) {
        models.push({ nodeId, classType, inputName, fileName: value, folder });
      }
    }
  }

  const missingModels = available
    ? models.filter((m) => !available.has(`${m.folder}/${m.fileName}`.replace(/\\/g, '/')) && !available.has(m.fileName.replace(/\\/g, '/')))
    : [];
  if (missingModels.length) warnings.push(`${missingModels.length} model file(s) are not on the volume yet and will download automatically on run.`);
  if (slots.outputs.length === 0) warnings.push('No SaveImage / SaveVideo / VHS_VideoCombine output node found; add an output node in ComfyUI before exporting.');
  if (slots.loras.length > 3) warnings.push(`${slots.loras.length} LoRA nodes detected; MiniMax H3 performs best with at most 3 focused LoRAs.`);
  if (slots.frames && (slots.frames && Number(api[slots.frames.nodeId].inputs[slots.frames.input]) % 17 !== 5) && videoScore > 0) {
    const frames = Number(api[slots.frames.nodeId].inputs[slots.frames.input]);
    if (Number.isFinite(frames) && frames > 0) warnings.push(`Frame count ${frames} does not satisfy MiniMax H3's frames % 17 == 5 rule (e.g. 73, 124, 243, 362).`);
  }

  const customNodeClassTypes = Array.from(classTypes).filter((c) => !WIDGET_INPUT_NAMES[c] && !/^(VAEEncode|VAEDecode|VAEDecodeAudio|CLIPVisionLoader|CLIPVisionEncode|ControlNetLoader|ControlNetApply|UpscaleModelLoader|ImageUpscaleWithModel|ImageScale|ImageScaleBy|ImageConcatMulti|SamplerCustom|SamplerCustomAdvanced|BasicGuider|BasicScheduler|KarrasScheduler|ExponentialScheduler|PolyexponentialScheduler|SDTurboScheduler|ManualSigmas|SplitSigmas|FlipSigmas|CFGGuider|DualCFGGuider|ClassifierFreeGuidance|Positive|Negative|Reroute|PrimitiveNode|Note|MarkdownNote|PreviewAny|ShowText|EasyPositive|EasyNegative)$/i.test(c));

  const kind: ComfyWorkflowKind = videoScore > 0 && imageScore === 0 ? 'video' : videoScore > 0 && imageScore > 0 ? 'both' : videoScore === 0 && imageScore > 0 ? 'image' : 'both';

  return {
    kind,
    nodeCount: Object.keys(api).length,
    classTypes: Array.from(classTypes),
    customNodeClassTypes,
    models,
    missingModels,
    slots,
    warnings,
  };
};

export const settingKey = (nodeId: string, inputName: string) => `${nodeId}.${inputName}`;

export const extractWorkflowSettings = (api: ComfyApiWorkflow): Record<string, unknown> => {
  const settings: Record<string, unknown> = {};
  for (const [nodeId, node] of Object.entries(api)) {
    for (const [inputName, value] of Object.entries(node.inputs)) {
      if (isWidgetValue(value)) settings[settingKey(nodeId, inputName)] = value;
    }
  }
  return settings;
};

export const listWorkflowWidgets = (api: ComfyApiWorkflow, opts?: { exposedOnly?: boolean; manifest?: WorkflowSlotMap }): WorkflowWidget[] => {
  const widgets: WorkflowWidget[] = [];
  const exposedKeys = new Set<string>();
  if (opts?.exposedOnly && opts.manifest) {
    const m = opts.manifest;
    for (const s of [m.prompt, m.negativePrompt, m.steps, m.cfg, m.width, m.height, m.frames, m.fps]) {
      if (s) exposedKeys.add(settingKey(s.nodeId, s.input));
    }
    for (const s of m.seeds) exposedKeys.add(settingKey(s.nodeId, s.input));
    for (const l of m.loras) {
      exposedKeys.add(settingKey(l.nodeId, l.nameInput));
      if (l.strengthInput) exposedKeys.add(settingKey(l.nodeId, l.strengthInput));
    }
    for (const s of [...m.images, ...m.videos, ...m.audios]) exposedKeys.add(settingKey(s.nodeId, s.input));
  }

  for (const [nodeId, node] of Object.entries(api)) {
    for (const [inputName, value] of Object.entries(node.inputs)) {
      if (!isWidgetValue(value)) continue;
      const key = settingKey(nodeId, inputName);
      if (opts?.exposedOnly && !exposedKeys.has(key)) continue;
      const folder = MODEL_INPUT_FOLDERS[inputName];
      const kind: WorkflowWidget['kind'] = folder ? 'model'
        : /seed/i.test(inputName) ? 'seed'
          : typeof value === 'number' ? 'number'
            : typeof value === 'boolean' ? 'boolean'
              : typeof value === 'string' ? (/text|prompt/i.test(inputName) ? 'text' : 'other')
                : 'other';
      widgets.push({
        key,
        nodeId,
        nodeTitle: nodeTitle(node),
        classType: node.class_type,
        inputName,
        value,
        kind,
        editable: true,
      });
    }
  }
  return widgets;
};

/** Returns a patched copy of the workflow; node types and links are never altered. */
export const applyWorkflowSettings = (
  api: ComfyApiWorkflow,
  settings: Record<string, unknown>,
  overrides?: Record<string, unknown>,
): ComfyApiWorkflow => {
  const merged = { ...settings, ...(overrides || {}) };
  const next: ComfyApiWorkflow = {};
  for (const [nodeId, node] of Object.entries(api)) {
    const inputs: Record<string, unknown> = { ...node.inputs };
    for (const [inputName, value] of Object.entries(inputs)) {
      if (!isWidgetValue(value)) continue;
      const key = settingKey(nodeId, inputName);
      if (key in merged) inputs[inputName] = merged[key];
    }
    next[nodeId] = { ...node, inputs };
  }
  return next;
};

export const patchWorkflowPrompt = (api: ComfyApiWorkflow, review: WorkflowReview, prompt: string, negativePrompt?: string): ComfyApiWorkflow => {
  const overrides: Record<string, unknown> = {};
  if (review.slots.prompt) overrides[settingKey(review.slots.prompt.nodeId, review.slots.prompt.input)] = prompt;
  if (negativePrompt !== undefined && review.slots.negativePrompt) {
    overrides[settingKey(review.slots.negativePrompt.nodeId, review.slots.negativePrompt.input)] = negativePrompt;
  }
  return applyWorkflowSettings(api, {}, overrides);
};

const summarizeNode = (node: ComfyApiNode): string => {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(node.inputs)) {
    if (isLink(value)) continue;
    if (typeof value === 'string' && value.length > 60) parts.push(`${key}: "${value.slice(0, 57)}…"`);
    else if (typeof value === 'string' || typeof value === 'number') parts.push(`${key}: ${value}`);
    if (parts.length >= 3) break;
  }
  return parts.join(' · ');
};

export const toReactFlowElements = (
  api: ComfyApiWorkflow,
  uiLayout?: Record<string, { x: number; y: number }>,
): { nodes: GraphNodeView[]; edges: GraphEdgeView[] } => {
  const ids = Object.keys(api);
  const depth = new Map<string, number>();
  const visiting = new Set<string>();
  const computeDepth = (id: string): number => {
    if (depth.has(id)) return depth.get(id)!;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    let d = 0;
    for (const value of Object.values(api[id]?.inputs || {})) {
      if (isLink(value) && api[String(value[0])]) d = Math.max(d, computeDepth(String(value[0])) + 1);
    }
    visiting.delete(id);
    depth.set(id, d);
    return d;
  };
  ids.forEach(computeDepth);

  const layerCounts = new Map<number, number>();
  const nodes: GraphNodeView[] = ids.map((id) => {
    const node = api[id];
    const layer = depth.get(id) || 0;
    const row = layerCounts.get(layer) || 0;
    layerCounts.set(layer, row + 1);
    const isOutput = OUTPUT_CLASS_PATTERN.test(node.class_type);
    return {
      id,
      type: 'comfyNode',
      position: uiLayout?.[id] ? { x: uiLayout[id].x, y: uiLayout[id].y } : { x: layer * 300, y: row * 150 },
      data: { label: nodeTitle(node), classType: node.class_type, summary: summarizeNode(node), isOutput },
    };
  });

  const edges: GraphEdgeView[] = [];
  for (const [targetId, node] of Object.entries(api)) {
    for (const [inputName, value] of Object.entries(node.inputs)) {
      if (!isLink(value)) continue;
      const source = String(value[0]);
      if (!api[source]) continue;
      edges.push({
        id: `${source}-${value[1]}-${targetId}-${inputName}`,
        source,
        target: targetId,
        sourceHandle: String(value[1]),
        targetHandle: inputName,
      });
    }
  }
  return { nodes, edges };
};
