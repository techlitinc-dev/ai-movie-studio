import type {
  MediaItem,
  ReferenceItem,
  ShotDesignerBeat,
  ShotDesignerState,
  ShotPrompt,
  StoryBible,
} from '../types';
import {
  buildBeatImagePrompt,
  buildGuidedShotPrompt,
  buildInBetweenPrompt,
  buildInBetweenStillPrompt,
  buildTimelineRenderPlan,
  findShotReferences,
  getShotDesignerTimeline,
  setInBetween,
  updateBeat,
} from './shotDesigner';
import {
  buildBeatDesignerPrompt,
  buildProjectLookContract,
  collectContinuityReferences,
  type BeatGenerationOptions,
} from './beatDesigner';
import { resolveBeatPresetPrompts } from './beatPresetResolver';
import { settingKey } from './comfyWorkflow';
import { getComfyWorkflow, parseComfyModelId } from './comfyWorkflowStore';
import { runSavedComfyWorkflow, type ReferenceImageInput } from './comfyWorkflowRunner';
import {
  editImageWithFalGptImage2,
  editImageWithFalNanoBanana2,
  generateImageWithFalGptImage2,
  generateImageWithFalNanoBanana2,
  generateVideoWithFalKlingO3,
  generateVideoWithFalKlingV3Image,
} from './falAiService';
import {
  generateImageWithRunPodQwenImageEdit2511,
  generateImageWithRunPodZImageTurbo,
} from './runpodImageService';
import { collectMediaIntoProject, writeProjectBinaryFile } from './projectService';
import { getBase64FromUrl } from '../utils/helpers';

export type StoredMediaItem = MediaItem & { path?: string };

export type ShotDesignerRunContext = {
  shot: ShotPrompt;
  designer: ShotDesignerState;
  references?: ReferenceItem[];
  mediaItems?: StoredMediaItem[];
  projectPath?: string | null;
  aspectRatio?: string;
  onMedia?: (item: StoredMediaItem) => void;
  onDesignerChange?: (next: ShotDesignerState) => void;
  onProgress?: (message: string) => void;
};

const toBase64List = async (urls: Array<string | undefined>, limit = 4): Promise<ReferenceImageInput[]> => {
  const unique = Array.from(new Set(urls.filter((u): u is string => Boolean(u)))).slice(0, limit);
  return Promise.all(unique.map(async (url) => {
    const { base64, mimeType } = await getBase64FromUrl(url);
    return { base64, mimeType };
  }));
};

const localizeItem = async (item: MediaItem, projectPath?: string | null): Promise<StoredMediaItem> => {
  if (!projectPath || !window.electron?.project?.exportVideo) return item;
  if (/^file:/i.test(item.url)) return item;
  try {
    const saved = await collectMediaIntoProject({ folderPath: projectPath, item });
    return { ...item, url: saved.url, path: saved.relativePath };
  } catch {
    return item;
  }
};

const saveBeatImage = async (ctx: ShotDesignerRunContext, beatId: string, item: MediaItem): Promise<ShotDesignerState> => {
  const stored = await localizeItem(item, ctx.projectPath);
  ctx.onMedia?.(stored);
  const next = updateBeat(ctx.designer, beatId, {
    imageUrl: stored.url,
    imageMediaId: stored.id,
    generatedBy: stored.generatedBy || 'AI',
  });
  ctx.onDesignerChange?.(next);
  return next;
};

export type ImageModelRunOptions = {
  imageSize?: '1K' | '2K' | '4K';
  quality?: 'low' | 'medium' | 'high';
  seed?: number;
  guidanceScale?: number;
  negativePrompt?: string;
  loraUrl?: string;
  loraScale?: number;
};

const runImageModel = async (
  modelId: string,
  prompt: string,
  refs: ReferenceImageInput[],
  aspectRatio: string,
  opts?: ImageModelRunOptions,
): Promise<MediaItem> => {
  const comfyId = parseComfyModelId(modelId);
  if (comfyId) {
    const workflow = getComfyWorkflow(comfyId);
    if (!workflow) throw new Error('Saved ComfyUI workflow not found. Re-import it in Manage ComfyUI workflows.');
    const overrides: Record<string, unknown> = {};
    const slots = workflow.review.slots;
    if (Number.isFinite(opts?.guidanceScale) && slots.cfg) {
      overrides[settingKey(slots.cfg.nodeId, slots.cfg.input)] = opts!.guidanceScale;
    }
    if (opts?.loraUrl?.trim() && slots.loras.length > 0) {
      const lora = slots.loras[0];
      overrides[settingKey(lora.nodeId, lora.nameInput)] = opts.loraUrl.trim();
      if (lora.strengthInput && Number.isFinite(opts.loraScale)) {
        overrides[settingKey(lora.nodeId, lora.strengthInput)] = opts.loraScale;
      }
    }
    return runSavedComfyWorkflow(workflow, prompt, {
      referenceImages: refs,
      negativePrompt: opts?.negativePrompt,
      overrides,
      ...(Number.isFinite(opts?.seed) && opts!.seed! >= 0 ? { seed: Math.round(opts!.seed!) } : {}),
    });
  }
  if (modelId === 'qwen') {
    const seed = Number.isFinite(opts?.seed) && opts!.seed! >= 0 ? Math.round(opts!.seed!) : -1;
    if (refs.length === 0) {
      return generateImageWithRunPodZImageTurbo(prompt, { aspectRatio, seed });
    }
    return generateImageWithRunPodQwenImageEdit2511(prompt, refs, { aspectRatio, outputFormat: 'png', seed });
  }
  if (modelId === 'z-turbo') {
    const seed = Number.isFinite(opts?.seed) && opts!.seed! >= 0 ? Math.round(opts!.seed!) : -1;
    return generateImageWithRunPodZImageTurbo(prompt, { aspectRatio, seed });
  }
  if (modelId === 'gpt-image-2') {
    const quality = opts?.quality || 'high';
    if (refs.length > 0) {
      const edited = await editImageWithFalGptImage2(prompt, refs, { aspectRatio: aspectRatio as '16:9' | '9:16' | '1:1' | '4:3' | '3:4', numOutputs: 1, quality, outputFormat: 'png' });
      if (!edited[0]) throw new Error('GPT Image 2 Edit returned no image.');
      return edited[0];
    }
    return generateImageWithFalGptImage2(prompt, { aspectRatio: aspectRatio as '16:9' | '9:16' | '1:1' | '4:3' | '3:4', numOutputs: 1, quality, outputFormat: 'png' });
  }
  const resolution = opts?.imageSize || '2K';
  if (refs.length > 0) {
    const edited = await editImageWithFalNanoBanana2(prompt, refs, { aspectRatio: aspectRatio as '16:9' | '9:16' | '1:1' | '4:3' | '3:4', resolution, numOutputs: 1 });
    if (!edited[0]) throw new Error('Nano Banana 2 Edit returned no image.');
    return edited[0];
  }
  return generateImageWithFalNanoBanana2(prompt, { aspectRatio: aspectRatio as '16:9' | '9:16' | '1:1' | '4:3' | '3:4', resolution, numOutputs: 1 });
};

export type BeatTakeResult = {
  designer: ShotDesignerState;
  takes: StoredMediaItem[];
  prompt: string;
  errors: string[];
};

export const generateBeatTakes = async (
  ctx: ShotDesignerRunContext & {
    storyBible?: StoryBible | null;
    beatId: string;
    options: BeatGenerationOptions;
  },
): Promise<BeatTakeResult> => {
  const index = ctx.designer.beats.findIndex((b) => b.id === ctx.beatId);
  if (index < 0) throw new Error('Beat not found.');
  const beat = ctx.designer.beats[index];
  const presets = resolveBeatPresetPrompts(ctx.options, ctx.storyBible);
  const contract = buildProjectLookContract({ storyBible: ctx.storyBible, shot: ctx.shot, references: ctx.references || [], designer: ctx.designer, beat, options: ctx.options, presets });
  const continuityRefs = collectContinuityReferences({ storyBible: ctx.storyBible, shot: ctx.shot, references: ctx.references || [], designer: ctx.designer, beat, options: ctx.options });
  const { prompt } = buildBeatDesignerPrompt({ storyBible: ctx.storyBible, shot: ctx.shot, references: ctx.references || [], designer: ctx.designer, beat, options: ctx.options, presets, contract, continuityRefs });

  const refs = await toBase64List(continuityRefs.map((r) => r.url), 8);
  const takeCount = Math.max(1, Math.min(4, Math.round(ctx.options.takeCount || 1)));
  const takes: StoredMediaItem[] = [];
  const errors: string[] = [];
  let currentDesigner = ctx.designer;

  for (let takeIndex = 0; takeIndex < takeCount; takeIndex += 1) {
    ctx.onProgress?.(`Generating take ${takeIndex + 1}/${takeCount} for ${beat.title} (${continuityRefs.length} continuity refs, ${contract.worldRules.length} world rules)…`);
    try {
      const seed = Number.isFinite(ctx.options.seed) && ctx.options.seed! >= 0
        ? Math.round(ctx.options.seed!) + takeIndex
        : undefined;
      const item = await runImageModel(ctx.options.modelId, prompt, refs, ctx.options.aspectRatio, { ...ctx.options, seed });
      const localized = await localizeItem(item, ctx.projectPath);
      const stored: StoredMediaItem = {
        ...localized,
        prompt,
        generatedBy: item.generatedBy || ctx.options.modelId,
        provenance: {
          kind: 'shot-designer',
          shotNumber: ctx.shot.shot,
          ...(ctx.shot.sceneNumber !== undefined ? { sceneNumber: ctx.shot.sceneNumber } : {}),
          beatId: beat.id,
          beatTitle: beat.title,
          role: 'keyframe',
          modelId: ctx.options.modelId,
          takeIndex: takeIndex + 1,
        },
      };
      ctx.onMedia?.(stored);
      takes.push(stored);
      if (takes.length === 1) {
        currentDesigner = updateBeat(currentDesigner, beat.id, {
          imageUrl: stored.url,
          imageMediaId: stored.id,
          generatedBy: stored.generatedBy || 'AI',
        });
        ctx.onDesignerChange?.(currentDesigner);
      }
    } catch (error) {
      errors.push(`Take ${takeIndex + 1}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (takes.length === 0) {
    throw new Error(errors.join('\n') || 'Beat generation returned no images.');
  }
  return { designer: currentDesigner, takes, prompt, errors };
};

export const generateBeatImage = async (
  ctx: ShotDesignerRunContext & { beatId: string; designerOverride?: ShotDesignerState },
): Promise<{ designer: ShotDesignerState; item: MediaItem }> => {
  const designer = ctx.designerOverride || ctx.designer;
  const index = designer.beats.findIndex((b) => b.id === ctx.beatId);
  if (index < 0) throw new Error('Beat not found.');
  const beat = designer.beats[index];
  const previousBeat = index > 0 ? designer.beats[index - 1] : null;
  const matchedRefs = findShotReferences(ctx.shot, ctx.references || []);
  const aspectRatio = ctx.aspectRatio || designer.aspectRatio || '16:9';

  const continuityUrls = previousBeat?.imageUrl
    ? [previousBeat.imageUrl, ...matchedRefs.map((r) => r.imageUrl || '')]
    : [ctx.shot.startFrameUrl || ctx.shot.imageUrl || '', ...matchedRefs.map((r) => r.imageUrl || '')];
  const refs = await toBase64List(continuityUrls, 4);
  const prompt = buildBeatImagePrompt({
    shot: ctx.shot,
    beat,
    previousBeat,
    referenceNames: matchedRefs.map((r) => r.name),
    aspectRatio,
  });
  ctx.onProgress?.(`Generating ${beat.title} with ${designer.imageModelId}…`);
  const item = await runImageModel(designer.imageModelId, prompt, refs, aspectRatio);
  const nextDesigner = await saveBeatImage({ ...ctx, designer }, beat.id, item);
  return { designer: nextDesigner, item };
};

export const generateInBetween = async (
  ctx: ShotDesignerRunContext & { fromBeatId: string; designerOverride?: ShotDesignerState },
): Promise<ShotDesignerState> => {
  let designer = ctx.designerOverride || ctx.designer;
  const index = designer.beats.findIndex((b) => b.id === ctx.fromBeatId);
  if (index < 0 || index >= designer.beats.length - 1) throw new Error('In-between requires a following beat.');
  const fromBeat = designer.beats[index];
  const toBeat = designer.beats[index + 1];
  if (!fromBeat.imageUrl || !toBeat.imageUrl) {
    throw new Error(`Generate keyframe images for ${fromBeat.title} and ${toBeat.title} first.`);
  }
  const existing = designer.inBetweens.find((ib) => ib.fromBeatId === fromBeat.id);
  const mode = existing?.mode || 'video';
  const aspectRatio = ctx.aspectRatio || designer.aspectRatio || '16:9';
  const segment = getShotDesignerTimeline(designer).segments[index];
  const durationSeconds = segment?.duration || 3;

  designer = setInBetween(designer, fromBeat.id, { status: 'generating', error: undefined });
  ctx.onDesignerChange?.(designer);

  try {
    if (mode === 'image') {
      const frameCount = Math.max(1, Math.min(4, Math.round(existing?.frameCount || 1)));
      const refs = await toBase64List([fromBeat.imageUrl, toBeat.imageUrl], 2);
      const frameUrls: string[] = [];
      for (let step = 0; step < frameCount; step += 1) {
        ctx.onProgress?.(`Generating in-between still ${step + 1}/${frameCount} for ${fromBeat.title} → ${toBeat.title}…`);
        const prompt = buildInBetweenStillPrompt({ fromBeat, toBeat, stepIndex: step, stepCount: frameCount });
        const item = await runImageModel(designer.imageModelId, prompt, refs, aspectRatio);
        const stored = await localizeItem(item, ctx.projectPath);
        ctx.onMedia?.(stored);
        frameUrls.push(stored.url);
      }
      const next = setInBetween(designer, fromBeat.id, { frameUrls, status: 'ready' });
      ctx.onDesignerChange?.(next);
      return next;
    }

    if (mode === 'video') {
      const prompt = buildInBetweenPrompt({ shot: ctx.shot, fromBeat, toBeat, customPrompt: existing?.prompt });
      const refs = await toBase64List([fromBeat.imageUrl, toBeat.imageUrl], 2);
      ctx.onProgress?.(`Generating video in-between ${fromBeat.title} → ${toBeat.title}…`);
      const videoModel = designer.videoModelId;
      const comfyId = parseComfyModelId(videoModel);
      let item: MediaItem;
      if (comfyId) {
        const workflow = getComfyWorkflow(comfyId);
        if (!workflow) throw new Error('Saved ComfyUI video workflow not found.');
        item = await runSavedComfyWorkflow(workflow, prompt, { referenceImages: refs });
      } else {
        const start = refs[0];
        const end = refs[1];
        const klingDuration = durationSeconds <= 3.5 ? 3 : durationSeconds <= 7.5 ? 5 : 10;
        const ratio = aspectRatio === '9:16' || aspectRatio === '1:1' ? aspectRatio : '16:9';
        if (videoModel === 'kling-o3-pro-fal') {
          item = await generateVideoWithFalKlingO3(prompt, start, {
            endImage: end,
            duration: klingDuration,
            aspectRatio: ratio,
            generateAudio: false,
            shotType: 'dynamic',
          });
        } else {
          item = await generateVideoWithFalKlingV3Image(prompt, start, {
            endImage: end,
            duration: klingDuration,
            aspectRatio: ratio,
            generateAudio: false,
            shotType: 'dynamic',
          });
        }
      }
      const stored = await localizeItem(item, ctx.projectPath);
      ctx.onMedia?.(stored);
      const next = setInBetween(designer, fromBeat.id, {
        videoUrl: stored.url,
        videoMediaId: stored.id,
        status: 'ready',
      });
      ctx.onDesignerChange?.(next);
      return next;
    }

    const cleared = setInBetween(designer, fromBeat.id, { status: 'idle', frameUrls: undefined, videoUrl: undefined, videoMediaId: undefined });
    ctx.onDesignerChange?.(cleared);
    return cleared;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const failed = setInBetween(designer, fromBeat.id, { status: 'error', error: message });
    ctx.onDesignerChange?.(failed);
    throw error;
  }
};

const toFileUrl = (filePath: string): string => {
  const normalized = filePath.replace(/\\/g, '/');
  const prefix = /^[a-zA-Z]:\//.test(normalized) ? 'file:///' : 'file://';
  return `${prefix}${encodeURI(normalized)}`;
};

export type RenderGuidedShotResult = {
  designer: ShotDesignerState;
  videoUrl: string;
  outputPath?: string;
  mediaItem?: StoredMediaItem;
  stitched: boolean;
};

export const renderGuidedShot = async (
  ctx: ShotDesignerRunContext & { autoGenerateMissing?: boolean; onShotVideo?: (videoUrl: string, item?: StoredMediaItem) => void },
): Promise<RenderGuidedShotResult> => {
  let designer = ctx.designer;
  const { segments } = getShotDesignerTimeline(designer);
  const canStitch = Boolean(ctx.projectPath && window.electron?.project?.exportVideo);

  for (const seg of segments) {
    if (!seg.beat.imageUrl) {
      if (!ctx.autoGenerateMissing) throw new Error(`Missing keyframe image for ${seg.beat.title}.`);
      const res = await generateBeatImage({ ...ctx, designerOverride: designer, beatId: seg.beat.id });
      designer = res.designer;
    }
    if (seg.inBetween?.mode === 'video' && !seg.inBetween.videoUrl) {
      if (!ctx.autoGenerateMissing && !canStitch) continue;
      designer = await generateInBetween({ ...ctx, designerOverride: designer, fromBeatId: seg.beat.id });
    }
    if (seg.inBetween?.mode === 'image' && !seg.inBetween.frameUrls?.length) {
      if (!ctx.autoGenerateMissing) throw new Error(`Generate in-between frames for ${seg.beat.title} first.`);
      designer = await generateInBetween({ ...ctx, designerOverride: designer, fromBeatId: seg.beat.id });
    }
  }

  const guidedPrompt = buildGuidedShotPrompt({ shot: ctx.shot, designer });
  const plan = buildTimelineRenderPlan({ designer });
  if (plan.missing.length > 0) {
    throw new Error(`Missing keyframe images for: ${plan.missing.join(', ')}.`);
  }

  if (!canStitch || !ctx.projectPath) {
    const firstVideo = plan.videoClips.find((c) => c.url)?.url || designer.beats[0]?.imageUrl || '';
    ctx.onProgress?.('Desktop project folder required to stitch multiple clips; returning the first available clip.');
    return { designer, videoUrl: firstVideo, stitched: false };
  }

  ctx.onProgress?.('Localizing media for FFmpeg stitch…');
  const renderMedia: StoredMediaItem[] = [];
  const mediaByKey = new Map<string, StoredMediaItem>();

  const ensureLocalized = async (key: string, name: string, type: 'video' | 'image' | 'audio', url?: string, mediaId?: string) => {
    const existing = mediaId ? ctx.mediaItems?.find((m) => m.id === mediaId) : undefined;
    if (existing?.path) {
      const stored = { ...existing, url: existing.url };
      renderMedia.push(stored);
      mediaByKey.set(key, stored);
      return stored;
    }
    if (!url) throw new Error(`Missing source for ${name}.`);
    const item: StoredMediaItem = existing
      ? { ...existing, url }
      : { id: `sd-${key}-${Date.now()}`, name, type, url, source: 'generated' };
    const stored = await localizeItem(item, ctx.projectPath);
    renderMedia.push(stored);
    mediaByKey.set(key, stored);
    return stored;
  };

  const dimensionForAspect = (ratio: string) => {
    if (ratio === '9:16') return { width: 1080, height: 1920 };
    if (ratio === '1:1') return { width: 1080, height: 1080 };
    if (ratio === '4:3') return { width: 1440, height: 1080 };
    return { width: 1920, height: 1080 };
  };

  const timelineClips = [];
  for (const clip of plan.videoClips) {
    const media = await ensureLocalized(clip.key, `${clip.label}.png`, clip.url ? 'video' : 'image', clip.url || clip.imageUrl, clip.mediaId);
    timelineClips.push({
      id: clip.key,
      mediaId: media.id,
      trackId: 'sd-video',
      start: clip.start,
      end: clip.start + clip.duration,
      duration: clip.duration,
      speed: 1,
      sourceIn: 0,
      sourceOut: clip.duration,
      effect: null,
    });
  }
  for (const clip of plan.audioClips) {
    const media = await ensureLocalized(clip.key, `${clip.kind}.mp3`, 'audio', clip.url, clip.mediaId);
    timelineClips.push({
      id: clip.key,
      mediaId: media.id,
      trackId: 'sd-audio',
      start: clip.start,
      end: clip.start + clip.duration,
      duration: clip.duration,
      speed: 1,
      sourceIn: 0,
      sourceOut: clip.duration,
      effect: null,
      volume: clip.volume,
    });
  }

  const { width, height } = dimensionForAspect(designer.aspectRatio || '16:9');
  const filename = `shot_${String(ctx.shot.shot).padStart(2, '0')}_guided_${Date.now().toString(36)}.mp4`;
  ctx.onProgress?.('Stitching beats, in-betweens, music and dialogue with FFmpeg…');

  const result = await window.electron!.project.exportVideo!({
    folderPath: ctx.projectPath,
    project: {
      mediaItems: renderMedia,
      timelineTracks: [
        { id: 'sd-video', type: 'video', name: 'V1 · Shot Designer' },
        { id: 'sd-audio', type: 'audio', name: 'A1 · Music & Dialogue' },
      ],
      timelineClips,
    },
    settings: {
      filename,
      width,
      height,
      fps: 24,
      bitrateKbps: 10000,
      gpuAcceleration: 'auto',
      delivery: {
        outputKind: 'video',
        scaleMode: 'fit',
        audio: { enabled: true, codec: 'aac', sampleRate: 48000, channels: 2, bitrateKbps: 192 },
      },
    },
  });
  if (!result.ok || !result.outputPath) {
    throw new Error(result.error || 'FFmpeg stitch failed.');
  }

  const exportedUrl = toFileUrl(result.outputPath);
  const finalItem = await localizeItem({
    id: `sd-shot-${ctx.shot.shot}-${Date.now()}`,
    name: `Shot ${ctx.shot.shot} · Guided Cut`,
    type: 'video',
    url: exportedUrl,
    source: 'generated',
    generatedBy: 'Shot Designer',
    prompt: guidedPrompt,
    duration: plan.totalDuration,
  }, ctx.projectPath);
  ctx.onMedia?.(finalItem);
  ctx.onShotVideo?.(finalItem.url, finalItem);
  ctx.onProgress?.('Guided shot render complete.');

  return {
    designer,
    videoUrl: finalItem.url,
    outputPath: result.outputPath,
    mediaItem: finalItem,
    stitched: true,
  };
};

export const writeBeatFrameToShotStart = async (
  projectPath: string | null | undefined,
  shot: ShotPrompt,
  beat: ShotDesignerBeat,
): Promise<string> => {
  if (!beat.imageUrl) throw new Error('Beat has no keyframe image yet.');
  if (!projectPath || !window.electron?.project?.exportVideo) return beat.imageUrl;
  const { base64, mimeType } = await getBase64FromUrl(beat.imageUrl);
  const ext = mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : 'png';
  const relativePath = `media/images/storyboards/shot_${String(shot.shot).padStart(2, '0')}_start_frame.${ext}`;
  const binary = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  await writeProjectBinaryFile(projectPath, relativePath, binary);
  return toFileUrl(`${projectPath.replace(/[/\\]+$/, '')}/${relativePath}`);
};
