import type { StoryBible } from '../types';
import { STYLE_PRESETS } from '../data/styleData';
import { SHOT_TYPE_PRESETS } from '../data/shotTypeData';
import { LIGHTING_PRESETS } from '../data/lightingData';
import { LENS_PRESETS } from '../data/cameraData';
import type { BeatGenerationOptions, BeatPresetPrompts } from './beatDesigner';

export const resolveBeatPresetPrompts = (
  options: BeatGenerationOptions,
  storyBible?: StoryBible | null,
): BeatPresetPrompts => {
  const selected = (storyBible?.selectedStyle || '').trim();
  const selectedPreset = STYLE_PRESETS.find((p) => p.id === selected || p.label.toLowerCase() === selected.toLowerCase());
  const stylePreset = options.stylePresetId
    ? STYLE_PRESETS.find((p) => p.id === options.stylePresetId)
    : selectedPreset;

  return {
    stylePrompt: stylePreset?.prompt || selected,
    worldLookPrompts: (storyBible?.worldbuilding?.lookStyleIds || [])
      .map((id) => STYLE_PRESETS.find((p) => p.id === id)?.prompt || '')
      .filter(Boolean),
    shotTypePrompt: options.shotTypePresetId ? SHOT_TYPE_PRESETS.find((p) => p.id === options.shotTypePresetId)?.prompt || '' : '',
    lightingPrompt: options.lightingPresetId ? LIGHTING_PRESETS.find((p) => p.id === options.lightingPresetId)?.prompt || '' : '',
    lensPrompt: options.lensPresetId ? LENS_PRESETS.find((p) => p.id === options.lensPresetId)?.prompt || '' : '',
  };
};
