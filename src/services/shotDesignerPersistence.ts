import type {
  ShotDesignerBeat,
  ShotDesignerDialogue,
  ShotDesignerInBetween,
  ShotDesignerMusic,
  ShotDesignerState,
} from '../types.ts';

export type ProjectShotDesignerBeat = Omit<ShotDesignerBeat, 'imageUrl'> & {
  imageUrl?: string;
  imagePath?: string;
};
export type ProjectShotDesignerInBetween = Omit<ShotDesignerInBetween, 'frameUrls' | 'videoUrl'> & {
  frameUrls?: string[];
  framePaths?: string[];
  videoUrl?: string;
  videoPath?: string;
};
export type ProjectShotDesignerMusic = Omit<ShotDesignerMusic, 'url'> & {
  url?: string;
  audioPath?: string;
};
export type ProjectShotDesignerDialogue = Omit<ShotDesignerDialogue, 'audioUrl'> & {
  audioUrl?: string;
  audioPath?: string;
};
export type ProjectShotDesignerState = Omit<ShotDesignerState, 'beats' | 'inBetweens' | 'music' | 'dialogue'> & {
  beats: ProjectShotDesignerBeat[];
  inBetweens: ProjectShotDesignerInBetween[];
  music?: ProjectShotDesignerMusic;
  dialogue: ProjectShotDesignerDialogue[];
};

export type PersistShotDesignerAsset = (input: {
  url: string;
  mediaId?: string;
  kind: 'image' | 'video' | 'audio';
  fallbackPath: string;
}) => Promise<string | undefined>;

const resetStatus = <T extends { status?: string }>(value: T): T => ({
  ...value,
  ...(value.status === 'generating' || value.status === 'queued' ? { status: 'idle' } : {}),
});

export const serializeShotDesignerForProject = async (
  designer: ShotDesignerState,
  persist: PersistShotDesignerAsset,
): Promise<ProjectShotDesignerState> => {
  const beats: ProjectShotDesignerBeat[] = [];
  const sourceBeats = Array.isArray(designer.beats) ? designer.beats : [];
  const sourceInBetweens = Array.isArray(designer.inBetweens) ? designer.inBetweens : [];
  const sourceDialogue = Array.isArray(designer.dialogue) ? designer.dialogue : [];
  for (const [index, source] of sourceBeats.entries()) {
    const beat = resetStatus(source);
    const { imageUrl, ...rest } = beat;
    const imagePath = imageUrl
      ? await persist({ url: imageUrl, mediaId: beat.imageMediaId, kind: 'image', fallbackPath: `media/shot-designer/beat-${index + 1}.png` })
      : undefined;
    beats.push({ ...rest, ...(imagePath ? { imagePath } : imageUrl ? { imageUrl } : {}) });
  }
  const inBetweens: ProjectShotDesignerInBetween[] = [];
  for (const source of sourceInBetweens) {
    const inBetween = resetStatus(source);
    const { frameUrls, videoUrl, ...rest } = inBetween;
    const framePaths: string[] = [];
    const retainedFrameUrls: string[] = [];
    for (const [frameIndex, url] of (frameUrls || []).entries()) {
      const path = await persist({ url, kind: 'image', fallbackPath: `media/shot-designer/ib-${frameIndex}.png` });
      if (path) framePaths.push(path);
      else retainedFrameUrls.push(url);
    }
    const videoPath = videoUrl
      ? await persist({ url: videoUrl, mediaId: inBetween.videoMediaId, kind: 'video', fallbackPath: 'media/shot-designer/ib-video.mp4' })
      : undefined;
    inBetweens.push({
      ...rest,
      ...(framePaths.length ? { framePaths } : {}),
      ...(retainedFrameUrls.length ? { frameUrls: retainedFrameUrls } : {}),
      ...(videoPath ? { videoPath } : videoUrl ? { videoUrl } : {}),
    });
  }
  const music = designer.music
    ? await (async (): Promise<ProjectShotDesignerMusic> => {
        const { url, ...rest } = designer.music!;
        const audioPath = url
          ? await persist({ url, mediaId: designer.music!.mediaId, kind: 'audio', fallbackPath: 'media/shot-designer/music.mp3' })
          : undefined;
        return { ...rest, ...(audioPath ? { audioPath } : url ? { url } : {}) };
      })()
    : undefined;
  const dialogue: ProjectShotDesignerDialogue[] = [];
  for (const [index, line] of sourceDialogue.entries()) {
    const { audioUrl, ...rest } = line;
    const audioPath = audioUrl
      ? await persist({ url: audioUrl, mediaId: line.audioMediaId, kind: 'audio', fallbackPath: `media/shot-designer/dialogue-${index}.mp3` })
      : undefined;
    dialogue.push({ ...rest, ...(audioPath ? { audioPath } : audioUrl ? { audioUrl } : {}) });
  }
  return {
    ...designer,
    beats,
    inBetweens,
    ...(music ? { music } : { music: undefined }),
    dialogue,
  };
};

export const hydrateShotDesignerFromProject = (
  designer: ProjectShotDesignerState,
  resolvePath: (path: string) => string,
): ShotDesignerState => ({
  ...designer,
  beats: (Array.isArray(designer.beats) ? designer.beats : []).map((beat) => ({
    ...beat,
    ...(beat.imagePath
      ? { imageUrl: resolvePath(beat.imagePath) }
      : beat.imageUrl ? { imageUrl: resolvePath(beat.imageUrl) } : {}),
  })),
  inBetweens: (Array.isArray(designer.inBetweens) ? designer.inBetweens : []).map((inBetween) => ({
    ...inBetween,
    ...(inBetween.framePaths?.length
      ? { frameUrls: inBetween.framePaths.map(resolvePath) }
      : inBetween.frameUrls ? { frameUrls: inBetween.frameUrls.map(resolvePath) } : {}),
    ...(inBetween.videoPath
      ? { videoUrl: resolvePath(inBetween.videoPath) }
      : inBetween.videoUrl ? { videoUrl: resolvePath(inBetween.videoUrl) } : {}),
  })),
  ...(designer.music
    ? {
        music: {
          ...designer.music,
          ...(designer.music.audioPath
            ? { url: resolvePath(designer.music.audioPath) }
            : designer.music.url ? { url: resolvePath(designer.music.url) } : {}),
        },
      }
    : { music: undefined }),
  dialogue: (Array.isArray(designer.dialogue) ? designer.dialogue : []).map((line) => ({
    ...line,
    ...(line.audioPath
      ? { audioUrl: resolvePath(line.audioPath) }
      : line.audioUrl ? { audioUrl: resolvePath(line.audioUrl) } : {}),
  })),
});
