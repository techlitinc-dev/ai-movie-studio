/**
 * OpenAI-compatible Shot Prompt, Continuity Refine, Motion Prompt, and ViMax Director services.
 */

import { llmRouter } from '../llm';
import { generateTextWithLlm } from './textGenerationService';

export type DirectorContext = Record<string, unknown>;

export const generateShotImagePrompts = async (...args: any[]): Promise<any> => {
  const res = await llmRouter.generateStructured<Record<string, unknown>>({
    slot: 'planner',
    taskLabel: 'generate-shot-image-prompts',
    schemaName: 'ShotImagePrompts',
    schema: {
      type: 'object',
      properties: {
        shots: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              shot: { type: 'string' },
              prompt: { type: 'string' },
              motionPrompt: { type: 'string' },
              camera: { type: 'string' },
              durationSeconds: { type: 'number' },
            },
            required: ['prompt'],
          },
        },
      },
      required: ['shots'],
    },
    systemPrompt:
      'Generate crisp still keyframe prompts freezing one single peak moment per shot. Never include spoken dialogue quotes, <d> tags, or aspect ratio strings inside the still prompt.',
    userPrompt: JSON.stringify(args),
    temperature: 0.4,
    maxTokens: 6000,
  });
  return res.data.shots ?? res.data;
};

export const generateExtraShotPrompt = async (payload: any): Promise<any> => {
  const res = await llmRouter.generateStructured<Record<string, unknown>>({
    slot: 'planner',
    taskLabel: 'generate-extra-shot-prompt',
    schemaName: 'ExtraShotPrompt',
    schema: {
      type: 'object',
      properties: {
        prompt: { type: 'string' },
        motionPrompt: { type: 'string' },
        camera: { type: 'string' },
      },
      required: ['prompt'],
    },
    systemPrompt: 'Create one complementary shot matching existing scene lighting, wardrobe, and screen direction. No spoken dialogue inside still prompt.',
    userPrompt: JSON.stringify(payload),
    temperature: 0.45,
    maxTokens: 1500,
  });
  return res.data;
};

export const shouldUsePreviousShotContext = async (
  payload: any,
): Promise<{ usePrevious: boolean; usePreviousShot: boolean; reason: string }> => {
  const res = await llmRouter.generateStructured<{ usePrevious: boolean; reason: string }>({
    slot: 'fast',
    taskLabel: 'should-use-prev-shot',
    schemaName: 'UsePrevShotDecision',
    schema: {
      type: 'object',
      properties: { usePrevious: { type: 'boolean' }, reason: { type: 'string' } },
      required: ['usePrevious', 'reason'],
    },
    systemPrompt: 'Decide if the next shot shares direct visual continuity with the previous shot.',
    userPrompt: JSON.stringify(payload),
    temperature: 0.1,
    maxTokens: 400,
  });
  return { ...res.data, usePreviousShot: res.data.usePrevious };
};

export const refineStoryboardPromptForContinuity = async (payload: any): Promise<any> => {
  return generateTextWithLlm(
    `Refine this storyboard still prompt for continuity without losing framing or subject intent. Never add spoken dialogue quotes.\n${JSON.stringify(payload)}`,
    { slot: 'writer', temperature: 0.3, maxTokens: 1200, taskLabel: 'refine-storyboard-continuity' },
  );
};

export const refineFilmingPromptForContinuity = async (payload: any): Promise<any> => {
  return generateTextWithLlm(
    `Refine this filming motion prompt for continuity, motivated camera movement, and physical realism. Preserve any existing <d> dialogue tags verbatim.\n${JSON.stringify(payload)}`,
    { slot: 'writer', temperature: 0.3, maxTokens: 1600, taskLabel: 'refine-filming-continuity' },
  );
};

export const generateMotionPromptForShot = async (...args: any[]): Promise<string> => {
  return generateTextWithLlm(
    `Write a concise, physically playable video motion prompt with clear subject action, motivated camera motion, and ambient sound.\n${JSON.stringify(args)}`,
    { slot: 'writer', temperature: 0.4, maxTokens: 1000, taskLabel: 'generate-motion-prompt' },
  );
};

export const generateViMaxStoryboardSceneByScene = async (...args: any[]): Promise<any> => {
  const res = await llmRouter.generateStructured<Record<string, unknown>>({
    slot: 'planner',
    taskLabel: 'vimax-storyboard-scenes',
    schemaName: 'ViMaxStoryboard',
    schema: {
      type: 'object',
      properties: {
        scenes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              sceneNumber: { type: 'integer' },
              slugline: { type: 'string' },
              shots: { type: 'array', items: { type: 'object' } },
            },
            required: ['slugline', 'shots'],
          },
        },
      },
      required: ['scenes'],
    },
    systemPrompt: 'Break the screenplay scenes into playable shots respecting screen direction, 180-degree axis, lighting, and motivated camera movement.',
    userPrompt: JSON.stringify(args),
    temperature: 0.35,
    maxTokens: 8000,
  });
  return res.data;
};

export const generateViMaxStoryboard = async (...args: any[]): Promise<any> => {
  return generateViMaxStoryboardSceneByScene(...args);
};
