import type {
  LookProfile,
  LookTest,
  MediaItem,
  ReferenceItem,
  ShotDesignerState,
  StoryBible,
} from '../types.ts';
import { createDefaultBeatOptions } from './beatDesigner.ts';
import { buildLookDevelopmentShot } from './lookDevelopment.ts';
import { generateBeatTakes, type StoredMediaItem } from './shotDesignerRunner.ts';

export type GenerateLookDevelopmentInput = {
  storyBible: StoryBible;
  look: LookProfile;
  kind: LookTest['kind'];
  references: ReferenceItem[];
  mediaItems?: StoredMediaItem[];
  sourceMedia?: MediaItem | null;
  projectPath?: string | null;
  takeCount?: number;
  modelId?: string;
  onProgress?: (message: string) => void;
};

export const generateLookDevelopmentTakes = async (
  input: GenerateLookDevelopmentInput,
): Promise<{ takes: StoredMediaItem[]; prompt: string; errors: string[] }> => {
  const { storyBible, look, kind } = input;
  const shot = buildLookDevelopmentShot({ look, kind, references: input.references, sourceMedia: input.sourceMedia });
  const action = shot.description;
  const beatId = `look-${look.id}-${kind}`;
  const designer: ShotDesignerState = {
    beats: [{ id: beatId, title: `${look.name} · ${kind}`, prompt: action, durationSeconds: 3, lookId: look.id, lookVersion: look.version }],
    inBetweens: [],
    dialogue: [],
    aspectRatio: createDefaultBeatOptions(storyBible).aspectRatio,
    imageModelId: input.modelId || 'nano-banana-2',
    videoModelId: 'kling-v3-pro-i2v-fal',
  };
  const options = {
    ...createDefaultBeatOptions(storyBible, designer),
    modelId: input.modelId || designer.imageModelId,
    takeCount: Math.max(1, Math.min(4, Math.round(input.takeCount || 1))),
    stylePresetId: look.stylePresetId || '',
    palette: look.palette ? { ...look.palette } : undefined,
    negativePrompt: look.negativePrompt || undefined,
  };
  const result = await generateBeatTakes({
    storyBible,
    shot,
    designer,
    beatId,
    options,
    references: input.references,
    mediaItems: input.mediaItems,
    projectPath: input.projectPath,
    onProgress: input.onProgress,
  });
  const takes = result.takes.map((item, index) => ({
    ...item,
    name: `${look.name} · ${kind} · Take ${index + 1}`,
    provenance: {
      kind: 'look-development' as const,
      lookId: look.id,
      lookVersion: look.version,
      lookName: look.name,
      role: kind === 'storyboard' ? 'candidate' as const : 'test' as const,
      testKind: kind,
      modelId: options.modelId,
      takeIndex: index + 1,
    },
  }));
  return { takes, prompt: result.prompt, errors: result.errors };
};
