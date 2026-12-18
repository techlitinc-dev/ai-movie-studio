/**
 * OpenAI-compatible Color Grading and Audio/Music prompt services.
 */

import { llmRouter } from '../llm';
import type { AudioScoreRequest, MediaItem, TimelineClip } from '../types';
import { editImage } from './mediaImageRouter';
import { generateTextWithLlm } from './textGenerationService';

export const suggestColorGrade = async (...args: any[]): Promise<any> => {
  const res = await llmRouter.generateStructured<Record<string, unknown>>({
    slot: 'fast',
    taskLabel: 'suggest-color-grade',
    schemaName: 'ColorGradeSuggestion',
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        description: { type: 'string' },
        exposure: { type: 'number' },
        contrast: { type: 'number' },
        saturation: { type: 'number' },
        temperature: { type: 'number' },
        tint: { type: 'number' },
        shadows: { type: 'string' },
        highlights: { type: 'string' },
      },
      required: ['description'],
    },
    systemPrompt: 'Suggest practical color grading adjustments suited to the scene mood and lighting.',
    userPrompt: JSON.stringify(args),
    temperature: 0.35,
    maxTokens: 1000,
  });
  return res.data;
};

export const matchReferenceGrade = async (...args: any[]): Promise<any> => {
  return suggestColorGrade('match-reference', ...args);
};

export const gradeImageFromPrompt = async (
  base64OrImage: string | { base64: string; mimeType: string },
  mimeTypeOrPrompt: string,
  maybePrompt?: string,
): Promise<{ filters: Record<string, unknown>; description: string; summary?: string }> => {
  const prompt = maybePrompt ?? mimeTypeOrPrompt;
  const res = await suggestColorGrade(prompt, typeof base64OrImage === 'string' ? { mimeType: mimeTypeOrPrompt } : { mimeType: base64OrImage.mimeType });
  return {
    filters: {
      exposure: res.exposure,
      contrast: res.contrast,
      saturation: res.saturation,
      temperature: res.temperature,
      tint: res.tint,
    },
    description: res.description || prompt,
    summary: res.description || prompt,
  };
};

export const analyzeAudioRequirements = async (...args: any[]): Promise<any> => {
  const res = await llmRouter.generateStructured<Record<string, unknown>>({
    slot: 'fast',
    taskLabel: 'analyze-audio-requirements',
    schemaName: 'AudioRequirements',
    schema: {
      type: 'object',
      properties: {
        ambience: { type: 'array', items: { type: 'string' } },
        sfx: { type: 'array', items: { type: 'string' } },
        musicNotes: { type: 'string' },
        dialogueNotes: { type: 'string' },
      },
      required: ['ambience', 'sfx'],
    },
    systemPrompt: 'List grounded room tone, foley, SFX, and restraint-first music requirements for the scene.',
    userPrompt: JSON.stringify(args),
    temperature: 0.3,
    maxTokens: 1500,
  });
  return res.data;
};

export const getAudioSuggestions = async (timelineClips: any[], mediaItems: MediaItem[]): Promise<string> => {
  return generateTextWithLlm(
    `Suggest concise room tone, SFX, and music cue opportunities for this timeline (${timelineClips.length} clips, ${mediaItems.length} media items). Keep score restrained.`,
    { slot: 'fast', temperature: 0.4, maxTokens: 1200, taskLabel: 'audio-suggestions' },
  );
};

export const generateSmartScore = async (
  timelineClips: TimelineClip[],
  mediaItems: MediaItem[],
): Promise<AudioScoreRequest[]> => {
  const res = await llmRouter.generateStructured<{ items: AudioScoreRequest[] }>({
    slot: 'planner',
    taskLabel: 'generate-smart-score',
    schemaName: 'SmartScorePlan',
    schema: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              start: { type: 'number' },
              duration: { type: 'number' },
              prompt: { type: 'string' },
              mood: { type: 'string' },
            },
            required: ['start', 'duration', 'prompt'],
          },
        },
      },
      required: ['items'],
    },
    systemPrompt: 'Create restrained music cue requests anchored strictly to earned emotional turns.',
    userPrompt: JSON.stringify({
      clips: timelineClips.map((c) => ({ id: c.id, start: c.start, duration: c.duration, name: (c as any).name })),
      mediaCount: mediaItems.length,
    }),
    temperature: 0.4,
    maxTokens: 2000,
  });
  return res.data.items;
};

export const generateMusicPromptForTimeline = async (
  ...args: any[]
): Promise<{ prompt: string; duration: number; mood: string; bpm?: number; instruments?: string[]; mixNotes?: string }> => {
  const res = await llmRouter.generateStructured<{
    prompt: string;
    duration: number;
    mood: string;
    bpm?: number;
    instruments?: string[];
    mixNotes?: string;
  }>({
    slot: 'writer',
    taskLabel: 'music-prompt-timeline',
    schemaName: 'MusicPromptForTimeline',
    schema: {
      type: 'object',
      properties: {
        prompt: { type: 'string' },
        duration: { type: 'number' },
        mood: { type: 'string' },
        bpm: { type: 'number' },
        instruments: { type: 'array', items: { type: 'string' } },
        mixNotes: { type: 'string' },
      },
      required: ['prompt', 'duration', 'mood'],
    },
    systemPrompt: 'Design one expressive, restrained instrumental music cue matching the timeline context.',
    userPrompt: JSON.stringify(args),
    temperature: 0.55,
    maxTokens: 700,
  });
  return res.data;
};
