import type {
  ReferenceItem,
  ShotDesignerBeat,
  ShotDesignerDialogue,
  ShotDesignerInBetween,
  ShotDesignerInBetweenMode,
  ShotDesignerState,
  ShotPrompt,
} from '../types.ts';
import { buildSurgicalEditPrompt } from '../utils/imagePromptRecipes.ts';

export const MIN_BEAT_DURATION = 0.5;
export const MAX_BEAT_DURATION = 30;
export const DEFAULT_BEAT_DURATION = 3;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const clampBeatDuration = (value: unknown): number => {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_BEAT_DURATION;
  return Math.round(clamp(num, MIN_BEAT_DURATION, MAX_BEAT_DURATION) * 10) / 10;
};

export const createShotDesignerId = (prefix: string): string =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export const createDefaultShotDesigner = (shot: ShotPrompt): ShotDesignerState => {
  const basePrompt = (shot.description || shot.prompt || 'The subject holds the frame with quiet tension.').trim();
  const beats: ShotDesignerBeat[] = [
    {
      id: createShotDesignerId('beat'),
      title: 'Beat 1 · Opening',
      prompt: basePrompt,
      durationSeconds: DEFAULT_BEAT_DURATION,
      status: 'idle',
      ...(shot.startFrameUrl || shot.imageUrl ? { imageUrl: shot.startFrameUrl || shot.imageUrl } : {}),
    },
    {
      id: createShotDesignerId('beat'),
      title: 'Beat 2 · Turn',
      prompt: 'Midpoint shift: the subject reacts, weight shifts, and the camera adjusts to the new eyeline.',
      durationSeconds: DEFAULT_BEAT_DURATION,
      status: 'idle',
    },
    {
      id: createShotDesignerId('beat'),
      title: 'Beat 3 · Resolve',
      prompt: 'Final beat: the action settles into the closing composition, eyes locked on the target.',
      durationSeconds: DEFAULT_BEAT_DURATION,
      status: 'idle',
      ...(shot.endFrameUrl ? { imageUrl: shot.endFrameUrl } : {}),
    },
  ];
  return {
    beats,
    inBetweens: [
      { fromBeatId: beats[0].id, mode: 'video', status: 'idle' },
      { fromBeatId: beats[1].id, mode: 'video', status: 'idle' },
    ],
    dialogue: shot.voiceoverText?.trim()
      ? [{ id: createShotDesignerId('dlg'), character: shot.characters?.[0] || 'Voice', text: shot.voiceoverText.trim(), startSeconds: 0.5, durationSeconds: 3, ...(shot.voiceoverUrl ? { audioUrl: shot.voiceoverUrl } : {}) }]
      : [],
    aspectRatio: '16:9',
    imageModelId: 'nano-banana-2',
    videoModelId: 'kling-v3-pro-i2v-fal',
  };
};

const VALID_MODES = new Set<ShotDesignerInBetweenMode>(['cut', 'video', 'image']);
const VALID_BEAT_STATUSES = new Set(['idle', 'queued', 'generating', 'ready', 'error']);

export const normalizeShotDesigner = (raw: unknown, shot: ShotPrompt): ShotDesignerState => {
  const fallback = createDefaultShotDesigner(shot);
  if (!raw || typeof raw !== 'object') return fallback;
  const input = raw as Partial<ShotDesignerState>;
  const rawBeats = Array.isArray(input.beats) ? input.beats : [];
  const beats: ShotDesignerBeat[] = rawBeats
    .filter((b): b is ShotDesignerBeat => Boolean(b && typeof b === 'object' && typeof b.id === 'string'))
    .map((b, index) => ({
      id: b.id,
      title: typeof b.title === 'string' && b.title.trim() ? b.title : `Beat ${index + 1}`,
      prompt: typeof b.prompt === 'string' ? b.prompt : '',
      durationSeconds: clampBeatDuration(b.durationSeconds),
      ...(typeof b.imageUrl === 'string' && b.imageUrl ? { imageUrl: b.imageUrl } : {}),
      ...(typeof b.imageMediaId === 'string' ? { imageMediaId: b.imageMediaId } : {}),
      ...(typeof b.generatedBy === 'string' ? { generatedBy: b.generatedBy } : {}),
      ...(typeof b.cameraNote === 'string' ? { cameraNote: b.cameraNote } : {}),
      ...(typeof b.generationOptions === 'object' && b.generationOptions ? { generationOptions: b.generationOptions } : {}),
      ...(typeof b.lookId === 'string' ? { lookId: b.lookId } : {}),
      ...(Number.isFinite(b.lookVersion) ? { lookVersion: b.lookVersion } : {}),
      ...(typeof b.updatedAt === 'string' ? { updatedAt: b.updatedAt } : {}),
      ...(typeof b.error === 'string' && b.error ? { error: b.error } : {}),
      status: b.status === 'generating' || b.status === 'queued'
        ? 'idle'
        : VALID_BEAT_STATUSES.has(b.status || '') ? b.status : b.imageUrl ? 'ready' : 'idle',
    }));
  const dialogue: ShotDesignerDialogue[] = Array.isArray(input.dialogue)
    ? input.dialogue
        .filter((d): d is ShotDesignerDialogue => Boolean(d && typeof d === 'object' && typeof d.id === 'string'))
        .map((d) => ({
          id: d.id,
          character: typeof d.character === 'string' ? d.character : '',
          text: typeof d.text === 'string' ? d.text : '',
          startSeconds: Math.max(0, Number(d.startSeconds) || 0),
          durationSeconds: Math.max(0.3, Number(d.durationSeconds) || 2),
          ...(typeof d.audioUrl === 'string' && d.audioUrl ? { audioUrl: d.audioUrl } : {}),
          ...(typeof d.audioMediaId === 'string' ? { audioMediaId: d.audioMediaId } : {}),
        }))
    : fallback.dialogue;

  const music = input.music && typeof input.music === 'object'
    ? {
        ...(typeof input.music.mediaId === 'string' ? { mediaId: input.music.mediaId } : {}),
        ...(typeof input.music.url === 'string' ? { url: input.music.url } : {}),
        ...(typeof input.music.name === 'string' ? { name: input.music.name } : {}),
        startSeconds: Math.max(0, Number(input.music.startSeconds) || 0),
        volume: Number.isFinite(input.music.volume) ? clamp(Number(input.music.volume), 0, 1) : 0.6,
        enabled: input.music.enabled !== false,
      }
    : undefined;

  const aspectRatio = typeof input.aspectRatio === 'string' && input.aspectRatio ? input.aspectRatio : fallback.aspectRatio;
  const imageModelId = typeof input.imageModelId === 'string' && input.imageModelId ? input.imageModelId : fallback.imageModelId;
  const videoModelId = typeof input.videoModelId === 'string' && input.videoModelId ? input.videoModelId : fallback.videoModelId;

  if (beats.length === 0) {
    return {
      ...fallback,
      ...(music ? { music } : {}),
      dialogue,
      aspectRatio,
      imageModelId,
      videoModelId,
    };
  }

  const beatIds = new Set(beats.map((b) => b.id));
  const rawInBetweens = Array.isArray(input.inBetweens) ? input.inBetweens : [];
  const inBetweens: ShotDesignerInBetween[] = beats.slice(0, -1).map((beat, index) => {
    const existing = rawInBetweens.find((ib) => ib && ib.fromBeatId === beat.id);
    const legacy = rawInBetweens[index];
    const source = existing || (legacy && !beatIds.has(legacy.fromBeatId) ? legacy : undefined);
    const mode = source && VALID_MODES.has(source.mode) ? source.mode : 'cut';
    return {
      fromBeatId: beat.id,
      mode,
      ...(Number.isFinite(source?.frameCount) ? { frameCount: clamp(Math.round(source!.frameCount!), 1, 4) } : {}),
      ...(typeof source?.prompt === 'string' && source.prompt.trim() ? { prompt: source.prompt } : {}),
      ...(Array.isArray(source?.frameUrls) && source.frameUrls.length ? { frameUrls: source.frameUrls.filter((u) => typeof u === 'string') } : {}),
      ...(typeof source?.videoUrl === 'string' && source.videoUrl ? { videoUrl: source.videoUrl } : {}),
      ...(typeof source?.videoMediaId === 'string' ? { videoMediaId: source.videoMediaId } : {}),
      ...(typeof source?.error === 'string' && source.error ? { error: source.error } : {}),
      status: source?.status === 'generating' ? 'idle' : source?.videoUrl ? 'ready' : source?.status || 'idle',
    };
  });

  return {
    beats,
    inBetweens,
    ...(music ? { music } : {}),
    dialogue,
    aspectRatio,
    imageModelId,
    videoModelId,
    ...(typeof input.updatedAt === 'string' ? { updatedAt: input.updatedAt } : {}),
  };
};

export const hasShotDesignerBeats = (designer?: ShotDesignerState | null): designer is ShotDesignerState =>
  Boolean(designer && Array.isArray(designer.beats) && designer.beats.length > 0);

export type ShotDesignerBeatSegment = {
  beat: ShotDesignerBeat;
  index: number;
  start: number;
  end: number;
  duration: number;
  inBetween: ShotDesignerInBetween | null;
  nextBeat: ShotDesignerBeat | null;
};

export const getInBetweenFor = (designer: ShotDesignerState, fromBeatId: string): ShotDesignerInBetween => ({
  fromBeatId,
  mode: 'cut',
  ...((Array.isArray(designer.inBetweens) ? designer.inBetweens : []).find((ib) => ib.fromBeatId === fromBeatId) || {}),
});

export const getShotDesignerTimeline = (designer: ShotDesignerState): {
  segments: ShotDesignerBeatSegment[];
  totalDuration: number;
} => {
  let cursor = 0;
  const beats = designer && Array.isArray(designer.beats) ? designer.beats : [];
  const segments = beats.map((beat, index) => {
    const duration = clampBeatDuration(beat.durationSeconds);
    const start = Math.round(cursor * 100) / 100;
    cursor += duration;
    const end = Math.round(cursor * 100) / 100;
    const nextBeat = beats[index + 1] || null;
    return {
      beat,
      index,
      start,
      end,
      duration,
      inBetween: nextBeat ? getInBetweenFor(designer, beat.id) : null,
      nextBeat,
    };
  });
  return { segments, totalDuration: Math.round(cursor * 100) / 100 };
};

const touch = (designer: ShotDesignerState): ShotDesignerState => ({
  ...designer,
  updatedAt: new Date().toISOString(),
});

export const updateBeat = (
  designer: ShotDesignerState,
  beatId: string,
  patch: Partial<Omit<ShotDesignerBeat, 'id'>>,
): ShotDesignerState => touch({
  ...designer,
  beats: designer.beats.map((b) => (b.id === beatId ? { ...b, ...patch, durationSeconds: patch.durationSeconds !== undefined ? clampBeatDuration(patch.durationSeconds) : b.durationSeconds, updatedAt: new Date().toISOString() } : b)),
});

export const addBeatAfter = (designer: ShotDesignerState, afterBeatId?: string | null): ShotDesignerState => {
  const beats = [...designer.beats];
  const index = afterBeatId ? beats.findIndex((b) => b.id === afterBeatId) : beats.length - 1;
  const insertAt = index >= 0 ? index + 1 : beats.length;
  const beat: ShotDesignerBeat = {
    id: createShotDesignerId('beat'),
    title: `Beat ${beats.length + 1}`,
    prompt: '',
    durationSeconds: DEFAULT_BEAT_DURATION,
  };
  beats.splice(insertAt, 0, beat);
  const renumbered = beats.map((b, i) => ({ ...b, title: b.title.replace(/^Beat \d+/, `Beat ${i + 1}`) }));
  return touch({ ...designer, beats: renumbered });
};

export const removeBeat = (designer: ShotDesignerState, beatId: string): ShotDesignerState => {
  if (designer.beats.length <= 1) return designer;
  const beats = designer.beats
    .filter((b) => b.id !== beatId)
    .map((b, i) => ({ ...b, title: b.title.replace(/^Beat \d+/, `Beat ${i + 1}`) }));
  const beatIds = new Set(beats.map((b) => b.id));
  const inBetweens = designer.inBetweens.filter((ib) => ib.fromBeatId !== beatId && beatIds.has(ib.fromBeatId));
  return touch({ ...designer, beats, inBetweens });
};

export const moveBeat = (designer: ShotDesignerState, beatId: string, delta: -1 | 1): ShotDesignerState => {
  const index = designer.beats.findIndex((b) => b.id === beatId);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= designer.beats.length) return designer;
  const beats = [...designer.beats];
  const [moved] = beats.splice(index, 1);
  beats.splice(target, 0, moved);
  const beatIds = new Set(beats.map((b) => b.id));
  const previousOrder = new Map(designer.beats.map((b, i) => [b.id, i]));
  const inBetweens = designer.inBetweens
    .filter((ib) => beatIds.has(ib.fromBeatId))
    .sort((a, b) => (previousOrder.get(a.fromBeatId) ?? 0) - (previousOrder.get(b.fromBeatId) ?? 0));
  return touch({
    ...designer,
    beats: beats.map((b, i) => ({ ...b, title: b.title.replace(/^Beat \d+/, `Beat ${i + 1}`) })),
    inBetweens,
  });
};

const withBeatOrder = (designer: ShotDesignerState, beats: ShotDesignerBeat[]): ShotDesignerState => touch({
  ...designer,
  beats: beats.map((beat, index) => ({ ...beat, title: beat.title.replace(/^Beat \d+/, `Beat ${index + 1}`) })),
  inBetweens: beats.slice(0, -1).map((beat) => designer.inBetweens.find((entry) => entry.fromBeatId === beat.id) || { fromBeatId: beat.id, mode: 'cut', status: 'idle' }),
});

export const reorderBeat = (designer: ShotDesignerState, beatId: string, targetIndex: number): ShotDesignerState => {
  const index = designer.beats.findIndex((beat) => beat.id === beatId);
  if (index < 0) return designer;
  const beats = [...designer.beats];
  const [moved] = beats.splice(index, 1);
  const bounded = Math.max(0, Math.min(beats.length, Math.round(targetIndex)));
  beats.splice(bounded, 0, moved);
  return withBeatOrder(designer, beats);
};

export const insertBeatAfter = (designer: ShotDesignerState, beat: ShotDesignerBeat, afterBeatId?: string | null): ShotDesignerState => {
  const beats = [...designer.beats];
  const afterIndex = afterBeatId ? beats.findIndex((entry) => entry.id === afterBeatId) : beats.length - 1;
  beats.splice(afterIndex < 0 ? beats.length : afterIndex + 1, 0, beat);
  return withBeatOrder(designer, beats);
};

export const duplicateBeatAfter = (designer: ShotDesignerState, beatId: string): ShotDesignerState => {
  const source = designer.beats.find((beat) => beat.id === beatId);
  if (!source) return designer;
  return insertBeatAfter(designer, {
    ...source,
    id: createShotDesignerId('beat'),
    title: `${source.title} Copy`,
    status: source.imageUrl ? 'ready' : 'idle',
    updatedAt: new Date().toISOString(),
  }, beatId);
};

export const moveBeatBetweenDesigners = (
  source: ShotDesignerState,
  target: ShotDesignerState,
  beatId: string,
  afterTargetBeatId?: string | null,
): { source: ShotDesignerState; target: ShotDesignerState } => {
  const beat = source.beats.find((entry) => entry.id === beatId);
  if (!beat || source.beats.length <= 1) return { source, target };
  return {
    source: removeBeat(source, beatId),
    target: insertBeatAfter(target, beat, afterTargetBeatId),
  };
};

export const setInBetween = (
  designer: ShotDesignerState,
  fromBeatId: string,
  patch: Partial<Omit<ShotDesignerInBetween, 'fromBeatId'>>,
): ShotDesignerState => {
  const existing = designer.inBetweens.find((ib) => ib.fromBeatId === fromBeatId);
  const next: ShotDesignerInBetween = {
    fromBeatId,
    mode: 'cut',
    ...(existing || {}),
    ...patch,
  };
  const inBetweens = existing
    ? designer.inBetweens.map((ib) => (ib.fromBeatId === fromBeatId ? next : ib))
    : [...designer.inBetweens, next];
  return touch({ ...designer, inBetweens });
};

export const upsertDialogue = (designer: ShotDesignerState, entry: ShotDesignerDialogue): ShotDesignerState => {
  const exists = designer.dialogue.some((d) => d.id === entry.id);
  return touch({
    ...designer,
    dialogue: exists ? designer.dialogue.map((d) => (d.id === entry.id ? entry : d)) : [...designer.dialogue, entry],
  });
};

export const removeDialogue = (designer: ShotDesignerState, id: string): ShotDesignerState => touch({
  ...designer,
  dialogue: designer.dialogue.filter((d) => d.id !== id),
});

export const findShotReferences = (shot: ShotPrompt, references: ReferenceItem[]): ReferenceItem[] => {
  const wanted = new Set((shot.characters || []).map((c) => c.trim().toLowerCase()).filter(Boolean));
  if (shot.environment) wanted.add(shot.environment.trim().toLowerCase());
  for (const product of shot.products || []) wanted.add(product.trim().toLowerCase());
  for (const ref of shot.contextReferences || []) {
    if (ref.name) wanted.add(ref.name.trim().toLowerCase());
  }
  const matched = references.filter((ref) => ref.imageUrl && (
    wanted.has(ref.name.trim().toLowerCase()) || (shot.characters || []).some((c) => ref.name.toLowerCase().includes(c.toLowerCase()))
  ));
  return matched.slice(0, 6);
};

export const buildBeatImagePrompt = (input: {
  shot: ShotPrompt;
  beat: ShotDesignerBeat;
  previousBeat?: ShotDesignerBeat | null;
  referenceNames?: string[];
  aspectRatio?: string;
}): string => {
  const { shot, beat, previousBeat } = input;
  const action = beat.prompt.trim() || shot.description || shot.prompt;
  const camera = beat.cameraNote?.trim() || shot.cameraMovementPreset || shot.cameraAngle || 'eye-level 47-degree natural cinema lens';
  const refs = (input.referenceNames || []).filter(Boolean);

  if (previousBeat?.imageUrl) {
    return buildSurgicalEditPrompt({
      goal: `advance the shot to "${beat.title}" while keeping full continuity with the previous keyframe`,
      change: `${action}. Camera: ${camera}.`,
      preserve: [
        'exact character identity, facial features, hairstyle, wardrobe and props',
        'location geometry, lighting direction, time of day and colour grade',
        'lens character, depth of field and film texture',
      ],
      fill: refs.length ? `Character and set references: ${refs.join(', ')}.` : undefined,
    });
  }

  const setting = [shot.sceneSlugline, shot.environment].filter(Boolean).join(' — ');
  return [
    `Cinematic film still, ${input.aspectRatio || '16:9'} frame${setting ? `, ${setting}` : ''}.`,
    refs.length ? `Match the attached reference designs for ${refs.join(', ')} exactly.` : '',
    `Action: ${action}.`,
    `Camera: ${camera}.`,
    'Grounded physiological acting, natural skin texture, practical motivated lighting, shallow cinematic contrast, no text or watermark.',
  ].filter(Boolean).join(' ');
};

export const buildInBetweenPrompt = (input: {
  shot: ShotPrompt;
  fromBeat: ShotDesignerBeat;
  toBeat: ShotDesignerBeat;
  customPrompt?: string;
}): string => {
  const { shot, fromBeat, toBeat } = input;
  const camera = fromBeat.cameraNote?.trim() || shot.cameraMovementPreset || 'smooth continuous camera move';
  const motion = input.customPrompt?.trim() || [
    `Starting from the first frame (${fromBeat.prompt.trim() || 'opening pose'}), move continuously into the final frame (${toBeat.prompt.trim() || 'closing pose'}).`,
    'One unbroken take with natural weight shifts, blinking, breathing and small eye saccades; no cuts, no morphing faces, no extra limbs.',
  ].join(' ');
  return [
    motion,
    `Camera: ${camera}.`,
    'Preserve exact character identity, wardrobe, set layout and lighting direction from the keyframes.',
  ].join(' ');
};

export const buildInBetweenStillPrompt = (input: {
  fromBeat: ShotDesignerBeat;
  toBeat: ShotDesignerBeat;
  stepIndex: number;
  stepCount: number;
}): string => {
  const { fromBeat, toBeat, stepIndex, stepCount } = input;
  const t = Math.round(((stepIndex + 1) / (stepCount + 1)) * 100);
  return buildSurgicalEditPrompt({
    goal: `create intermediate keyframe ${stepIndex + 1} of ${stepCount} (${t}% of the way from Image 1 to Image 2)`,
    change: `Blend the pose, gesture, eyeline and framing ${t}% of the way from Image 1 ("${fromBeat.prompt.trim()}") toward Image 2 ("${toBeat.prompt.trim()}").`,
    preserve: [
      'identical character identity, face, hair, wardrobe and props from both keyframes',
      'same location, lighting direction, time of day and colour grade',
      'same lens and photorealistic film texture',
    ],
  });
};

export const buildGuidedShotPrompt = (input: {
  shot: ShotPrompt;
  designer: ShotDesignerState;
}): string => {
  const { shot, designer } = input;
  const { segments, totalDuration } = getShotDesignerTimeline(designer);
  const setting = [shot.sceneSlugline, shot.environment].filter(Boolean).join(' — ') || shot.description || shot.prompt;
  const beatLines = segments.map((seg) => {
    const transition = seg.inBetween
      ? seg.inBetween.mode === 'cut'
        ? 'hard cut at end of beat'
        : seg.inBetween.mode === 'video'
          ? 'seamless in-between into the next beat keyframe'
          : `morph through ${seg.inBetween.frameCount || 1} intermediate keyframe(s) into the next beat`
      : 'hold final composition';
    return `[${seg.start.toFixed(1)}s–${seg.end.toFixed(1)}s] ${seg.beat.title}: ${seg.beat.prompt.trim() || 'Hold the keyframe.'} Camera: ${seg.beat.cameraNote?.trim() || shot.cameraMovementPreset || 'steady cinematic framing'}. (${transition})`;
  });
  const dialogueLines = designer.dialogue
    .filter((d) => d.text.trim())
    .sort((a, b) => a.startSeconds - b.startSeconds)
    .map((d) => `[${d.startSeconds.toFixed(1)}s] ${d.character || 'Character'}: "${d.text.trim()}"`);
  const musicLine = designer.music?.enabled && designer.music.url
    ? `Music enters at ${designer.music.startSeconds.toFixed(1)}s (${Math.round((designer.music.volume ?? 0.6) * 100)}% volume), ducking under dialogue.`
    : '';

  return [
    `SCENE CONTEXT: ${setting}. Total duration ${totalDuration.toFixed(1)}s, ${designer.aspectRatio}.`,
    'REFERENCES: Numbered beat keyframes in timeline order; each beat begins on its matching keyframe.',
    `BEAT TIMELINE:\n${beatLines.join('\n')}`,
    `CAMERA: ${shot.cameraMovementPreset || 'Continuous motivated camera, natural 47-degree lens, stable horizon.'}`,
    dialogueLines.length ? `DIALOGUE:\n${dialogueLines.join('\n')}` : '',
    musicLine ? `AUDIO: ${musicLine}` : '',
    'LOCKS: Identical faces, hairstyles, wardrobe, props, lighting direction and colour grade across every beat; physiological acting only.',
  ].filter(Boolean).join('\n\n');
};

export const buildKlingMultiPrompt = (designer: ShotDesignerState): Array<{ prompt: string; duration: number }> =>
  getShotDesignerTimeline(designer).segments.map((seg) => ({
    prompt: [
      `${seg.beat.title}: ${seg.beat.prompt.trim()}`,
      seg.beat.cameraNote?.trim() || '',
      seg.inBetween?.prompt?.trim() || '',
    ].filter(Boolean).join(' '),
    duration: Math.max(1, Math.round(seg.duration)),
  }));

export const buildTimelineRenderPlan = (input: {
  designer: ShotDesignerState;
  resolveMediaPath?: (mediaId?: string, url?: string) => string | undefined;
}): {
  videoClips: Array<{ key: string; label: string; start: number; duration: number; url?: string; imageUrl?: string; mediaId?: string }>;
  audioClips: Array<{ key: string; kind: 'music' | 'dialogue'; start: number; duration: number; volume: number; url?: string; mediaId?: string }>;
  totalDuration: number;
  missing: string[];
} => {
  const { designer } = input;
  const { segments, totalDuration } = getShotDesignerTimeline(designer);
  const videoClips: Array<{ key: string; label: string; start: number; duration: number; url?: string; imageUrl?: string; mediaId?: string }> = [];
  const missing: string[] = [];

  for (const seg of segments) {
    const frames = seg.inBetween?.mode === 'image' && seg.inBetween.frameUrls?.length
      ? [seg.beat.imageUrl, ...seg.inBetween.frameUrls]
      : [seg.beat.imageUrl];
    if (seg.inBetween?.mode === 'video' && seg.inBetween.videoUrl) {
      videoClips.push({
        key: `seg-${seg.beat.id}-video`,
        label: `${seg.beat.title} (in-between video)`,
        start: seg.start,
        duration: seg.duration,
        url: seg.inBetween.videoUrl,
        mediaId: seg.inBetween.videoMediaId,
      });
      continue;
    }
    const validFrames = frames.filter((u): u is string => Boolean(u));
    if (validFrames.length === 0) {
      missing.push(seg.beat.title);
      continue;
    }
    const slice = seg.duration / validFrames.length;
    validFrames.forEach((url, frameIndex) => {
      videoClips.push({
        key: `seg-${seg.beat.id}-${frameIndex}`,
        label: validFrames.length > 1 ? `${seg.beat.title} (in-between ${frameIndex + 1}/${validFrames.length})` : seg.beat.title,
        start: Math.round((seg.start + frameIndex * slice) * 100) / 100,
        duration: Math.round(slice * 100) / 100,
        imageUrl: url,
      });
    });
  }

  const audioClips: Array<{ key: string; kind: 'music' | 'dialogue'; start: number; duration: number; volume: number; url?: string; mediaId?: string }> = [];
  if (designer.music?.enabled && (designer.music.url || designer.music.mediaId)) {
    const start = Math.max(0, designer.music.startSeconds || 0);
    if (start < totalDuration) {
      audioClips.push({
        key: 'music',
        kind: 'music',
        start,
        duration: Math.round((totalDuration - start) * 100) / 100,
        volume: designer.music.volume ?? 0.6,
        url: designer.music.url,
        mediaId: designer.music.mediaId,
      });
    }
  }
  for (const line of designer.dialogue) {
    if (!line.audioUrl && !line.audioMediaId) continue;
    audioClips.push({
      key: `dlg-${line.id}`,
      kind: 'dialogue',
      start: Math.max(0, line.startSeconds),
      duration: Math.max(0.2, line.durationSeconds),
      volume: 1,
      url: line.audioUrl,
      mediaId: line.audioMediaId,
    });
  }

  return { videoClips, audioClips, totalDuration, missing };
};
